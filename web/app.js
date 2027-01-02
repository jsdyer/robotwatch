/* Robot Watch · By Jeffrey Dyer. Case links contain only public archive IDs. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const labels = {direct:'Tool screening', context:'Indirect evidence', unknown:'Unresolved'};
const fmt = new Intl.NumberFormat('en-CA');
const n = x => Number.isFinite(x) ? fmt.format(x) : '—';
const pct = (a,b) => (a / b * 100).toFixed(1) + '%';
const pretty = day => new Date(day+'T00:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const caseTitle = r => r.name+' · '+pretty(r.day)+' · '+n(r.views)+' views';
const blockName = k => k === 0 ? 'Peak' : (k>0?'+':'')+k*5;
const text = (id,value) => { $(id).textContent=value; };
const show = (id,on) => { $(id).hidden=!on; };
function el(tag,txt,cls){
  const node=document.createElement(tag);
  if(txt != null)node.textContent=txt;
  if(cls)node.className=cls;
  return node;
}
function track(num,max){
  const bar=el('span',null,'track'),fill=el('i');
  fill.style.width=(max?100*num/max:0)+'%';
  bar.setAttribute('aria-hidden','true');
  bar.append(fill);return bar;
}
function link(url,title){
  const a=el('a',title);a.href=url;a.referrerPolicy='no-referrer';return a;
}
function makeTable(title,headers,rows){
  const wrap=el('div',null,'table-wrap');
  const table=el('table');table.setAttribute('aria-label',title);
  const head=table.createTHead().insertRow();
  for(const header of headers){
    const cell=el('th',header);cell.scope='col';head.append(cell);
  }
  const body=table.createTBody();
  for(const values of rows){
    const row=body.insertRow();
    for(const [i,value] of values.entries()){
      const cell=el(i===0?'th':'td',value);
      if(!i)cell.scope='row';row.append(cell);
    }
  }
  wrap.append(table);return wrap;
}
const dates = (a,b) => b.day.localeCompare(a.day);
const by = field => (a,b) => b[field]-a[field] || dates(a,b);
let archive=null, cases=[], local=false, current=null, other=null, updateLens;
let sameScale=false, timer=null, position=0, page=0;
const studies=[...document.querySelectorAll('.study[data-day]')].map(section=>({
  id:section.id,kind:'study',...section.dataset,
  title:section.querySelector('h3').textContent
}));
const distributedCount=studies.filter(s=>s.auto==='distributed').length;
const httpCount=studies.filter(s=>s.auto==='http').length;
const idLink = r => r.kind==='study'?'#'+r.id:'#case='+encodeURIComponent(r.id);
const canonical = r => 'https://coolcode.ca/robotwatch/'+idLink(r);
const setHash = value => history.replaceState(null,'',location.pathname+location.search+value);
const warn = message => { text('notice',message);show('notice',Boolean(message)); };
function stop(){
  clearInterval(timer);timer=null;
  text('play','▷ Replay');
}
let replay;
const plotViewport=el('div',null,'plot-viewport');
$('plot').before(plotViewport);
plotViewport.append($('plot'));
function selectPosition(k){
  position=Math.max(replay.start,Math.min(replay.end,k));
  const rows=other?[current,other]:[current];
  const distance=Math.abs(position)*5;
  const title=position===0?'Peak five minutes':distance+' min '+(position<0?'before':'after')+' peak';
  const value=title+' · '+rows.map((r,i)=>(other?r.name+(current.name===other.name?' ('+pretty(r.day)+')':'')+' · ':'')+
    burstWindow.label(replay.series[i].get(position))).join('   /   ');
  $('scrub').value=String(position);$('scrub').setAttribute('aria-valuetext',value);
  text('reading',value);
  for(const bar of $('plot').querySelectorAll('button[data-slot]')){
    bar.setAttribute('aria-pressed',String(Number(bar.dataset.slot)===position));
  }
  const active=$('plot').children[position-replay.start+Number(replay.earlier)];
  if(active&&plotViewport.scrollWidth>plotViewport.clientWidth){
    const left=active.getBoundingClientRect().left-plotViewport.getBoundingClientRect().left;
    if(left<0||left+active.offsetWidth>plotViewport.clientWidth||position===0)
      plotViewport.scrollLeft+=left+(active.offsetWidth-plotViewport.clientWidth)/2;
  }
}
function draw(){
  if(!current)return;
  stop();
  $('fit').setAttribute('aria-pressed',String(!sameScale));
  $('same').setAttribute('aria-pressed',String(sameScale));
  const rows=other?[current,other]:[current];
  replay=burstWindow.range(rows);
  const {series,start,end,playStart,playEnd}=replay;
  const max=Math.max(...(sameScale?cases:rows).flatMap(r=>Object.values(r.bins)));
  const top=Math.ceil(max*1.22);
  const legend=$('legend'),graph=$('plot');
  legend.replaceChildren(el('span',other?current.name+' · '+pretty(current.day):'Pageviews','key'),el('span','Peak','key peak'));
  if(other)legend.append(el('span',other.name+' · '+pretty(other.day),'key other'));
  legend.append(el('span','0–'+n(top)+' views','mono'));
  graph.replaceChildren();graph.classList.toggle('dual',Boolean(other));graph.classList.toggle('large',max>=1000);
  replay.earlier=!local&&start>-burstWindow.radius;
  const later=!local&&end<burstWindow.radius;
  const cap='var(--bookend) ';
  graph.style.gridTemplateColumns=(replay.earlier?cap:'')+'repeat('+(end-start+1)+', minmax(0,1fr)) '+(later?cap:'');
  graph.style.setProperty('--steps',end-start+1);
  graph.style.setProperty('--caps',Number(replay.earlier)+Number(later));
  if(replay.earlier)graph.append(el('span','Earlier counts not published','bookend'));
  $('scrub').min=start;$('scrub').max=end;
  show('replay-controls',start!==end);
  $('play').hidden=playStart===playEnd;
  for(let k=start;k<=end;k++){
    if(series.every(s=>!s.has(k))){
      const gap=el('span',null,'empty-block');
      gap.append(el('span','Gap'),el('span',blockName(k),'axis'));
      gap.title=blockName(k)+' minutes · No comparable reading';
      graph.append(gap);
      continue;
    }
    const btn=el('button',null,'bar'+(k===0?' peak':''));
    btn.dataset.slot=k;
    const info=[];
    rows.forEach((r,i)=>{
      const item=series[i].get(k);
      const b=el('span',null,r===other?'value other':'value');
      if(!item)b.classList.add('missing-block');
      else if(item.kind!=='count')b.classList.add('quiet-block');
      b.style.setProperty('--h',item?.count?100*item.count/top+'%':'0%');
      b.append(el('b',burstWindow.label(item,true)));btn.append(b);
      info.push(r.name+' '+burstWindow.label(item));
    });
    btn.append(el('span',blockName(k),'axis'));
    btn.title=(k?blockName(k)+' minutes':'Peak')+' · '+info.join(' / ');
    btn.setAttribute('aria-label',btn.title);
    btn.onclick=()=>{stop();selectPosition(k);};
    graph.append(btn);
  }
  if(later)graph.append(el('span','Later counts not published','bookend'));
  const checked=series.every(s=>[...s.values()].every(r=>r.checked));
  const note=local?'Only the counts in your file are shown.':
    checked?'All 30 receiver checks passed in each block with a reading. Browser reports can still be missed.':
    'These are recorded totals. Independent receiver checks do not cover every block shown.';
  const gaps=series.some(s=>s.size<end-start+1);
  const extra=gaps||later||replay.earlier?' Stripes mark missing context. They tell us nothing about how quiet it was.':'';
  const limit=playStart!==start||playEnd!==end?' Select a block beyond a gap to inspect it separately.':'';
  const scroll=plotViewport.scrollWidth>plotViewport.clientWidth?' Scroll sideways for more blocks.':'';
  text('block-note',(start===end?'Only the peak block can be shown. ':'Each step is five minutes. ')+scroll+extra+limit+' '+note);
  selectPosition(position);
}
$('play').onclick=()=>{
  if(timer){stop();return;}
  if(replay.playStart===replay.playEnd)return;
  selectPosition(replay.playStart);text('play','Ⅱ Pause');
  timer=setInterval(()=>{selectPosition(position+1);if(position===replay.playEnd)stop();},850);
};
$('scrub').oninput=e=>{stop();selectPosition(Number(e.target.value));};
$('peak').onclick=()=>{stop();selectPosition(0);};
$('fit').onclick=()=>{sameScale=false;draw();};
$('same').onclick=()=>{sameScale=true;draw();};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
function comparison(){
  show('difference',Boolean(other));
  if(other){
    const a=current,b=other;
    const t=makeTable('Side-by-side case totals',['Case',a.name,b.name],[
      ['Observed',pretty(a.day),pretty(b.day)],
      ...(local?[['Peak ends (UTC)',localBursts.endTime(a),localBursts.endTime(b)]]:[]),
      ['Views',n(a.views),n(b.views)],['Minutes',n(a.duration),n(b.duration)],
      ['Busiest minute',n(a.peak1),n(b.peak1)],
      ['Five-minute peak',n(a.peak),n(b.peak)],['Estimated IPs',a.reach||'—',b.reach||'—'],
      ['Screened',n(a.checked),n(b.checked)],['Flagged',n(a.flags),n(b.flags)]
    ]);
    t.tabIndex=0;
    $('difference').replaceChildren(t,el('p','Both charts use the same scale and align the busiest five minutes. Blocks need not coincide in real time.','quiet small'));
    if(local){
      const {gap,shared}=localBursts.overlap(a,b);
      const timing=gap?'The two peaks ended '+n(gap)+(gap===1?' minute':' minutes')+' apart. ':'Both peaks ended in the same minute. ';
      const overlap=shared?'Both peaks had views in '+n(shared)+(shared===1?' shared minute. ':' shared minutes. '):'The peaks had no active minutes in common. ';
      $('difference').prepend(el('p',timing+overlap+'Timing alone cannot tell you whether the bursts had the same cause.'));
    }
  }else $('difference').replaceChildren();
  draw();
}
$('compare').onchange=()=>{
  other=cases.find(r=>r.id===$('compare').value)||null;
  comparison();
};
const hasNetwork = r => robotWatchAgents(r)?.rows.some(a=>a.network);
function networkClues(report){
  const list=$('network-rows');
  list.replaceChildren();
  const checked=report?.rows.filter(a=>a.network)||[];
  show('network-jump',!local && checked.length>0);
  show('network-limits',checked.length>0);
  if(!checked.length){
    text('network-note',report
      ? 'No check to show. Older bursts can predate the check. Some names have no supported list. Incomplete checks and small groups also stay out of the archive.'
      : 'No check to show. The first five cases came before network checks began. We can’t reconstruct them because Robot Watch keeps no addresses.');
    return;
  }
  text('network-note','CoolCode compared the source of each report with the network list published for the named crawler. Each bar covers only views carrying that name.');
  for(const {family,views,network} of checked){
    const row=el('div',null,'row');
    const head=el('div',null,'flex');
    head.append(el('strong',family),el('span',n(views)+' views'));
    const key=el('div',null,'flex');
    key.append(el('span',n(network.match)+' on the list · '+pct(network.match,views),'listed'),
      el('span',n(network.outside)+' outside the list','outside'));
    row.append(head,track(network.match,views),key);
    list.append(row);
  }
}
$('network-jump').onclick=()=>{
  $('network-check').focus({preventScroll:true});
  $('network-check').scrollIntoView({block:'center'});
};
function caseClues(r){
  const clue=robotWatchClue(r,cases);
  text('clue-title',clue.title);
  text('clue-text',clue.fact);
  show('compare-clue',Boolean(clue.peer));
  $('compare-clue').onclick=()=>{
    other=clue.peer;
    $('compare').value=other.id;
    position=0;
    comparison();
    $('peak').focus({preventScroll:true});
    $('plot').closest('figure').scrollIntoView();
  };
  const report=robotWatchAgents(r);
  const list=$('agent-rows');
  list.replaceChildren();
  show('agent-jump',!local);
  show('software',!local);
  networkClues(report);
  if(local)return;
  text('agent-jump',report?'User agents · '+report.rows[0].family+' ↓':'What can we tell about the bots? ↓');
  if(!report){
    text('software-note','No software breakdown was published for this case. Earlier bursts and cases with incomplete or small groups can lack labels.');
    text('agent-coverage','Daily crawler counts cover every participating tool. They cannot tell us which software opened '+r.name+' during this burst.');
    return;
  }
  text('software-note','A user agent is how software describes itself. A recognised automation signal takes priority over a browser name. Each bar shows a share of all '+n(r.views)+' views in this burst.');
  for(const {family,views,signal} of report.rows){
    const row=el('div',null,'row'+(signal?' flagged':''));
    const head=el('div',null,'flex');
    head.append(el('strong',family),el('span',n(views)+' views · '+pct(views,r.views)));
    const label=signal?'Automation signal':family==='Unknown'?'No usable description':family==='Other'?'Unrecognised software':'Browser family';
    row.append(head,track(views,r.views),el('small',label));
    list.append(row);
  }
  const coverage=report.hidden?n(report.hidden)+' views have labels withheld to protect small groups. ':'All views are represented. ';
  text('agent-coverage',coverage+'Labels need at least ten views. Software names can be imitated, and a browser name alone cannot tell us whether a person was there.');
}
$('agent-jump').onclick=()=>{
  $('software').focus({preventScroll:true});
  $('finding').scrollIntoView();
};
function evidence(r){
  const badge=$('evidence');
  badge.className='badge '+r.kind;
  badge.textContent=labels[r.kind];
  $('finding').className='finding '+r.kind;
  let heading,signal;
  if(r.kind==='context'){
    heading='An unusually strong indirect signal';
    signal='All '+n(r.all)+' tool pageviews during this burst carried a crawler or preview signature. The all-tool totals matched in each of the '+r.matched+' minutes. This strongly suggests automation. Screening for individual tools began later, so we cannot attribute the burst to a specific crawler.';
  }else if(r.kind==='direct'){
    heading=Number.isFinite(r.flags)&&r.checked?n(r.flags)+' flagged out of '+n(r.checked)+' screened':'Some figures are withheld';
    signal=Number.isFinite(r.flags)&&r.checked?'The filter flagged '+pct(r.flags,r.checked)+' of the screened views. ':'Small screening groups are withheld. ';
    if(r.checked)signal+=r.checked===r.views?'All reported views were screened. ':'Screening covered '+pct(r.checked,r.views)+' of the burst. The remaining activity is unclassified. ';
    signal+='Software signatures can be imitated. Unflagged views can include automation.';
  }else{
    heading='A traffic spike with no screening verdict';
    signal='There is too little evidence to tell a shared link from a crawler or another automated process. The size and speed of the burst alone cannot establish the cause.';
  }
  text('signal-title',heading);text('signal',signal);
  const complete=r.kind==='direct' && r.checked===r.views;
  show('popularity',complete);
  if(complete){
    const omit=$('hide-flagged');
    omit.checked=false;
    omit.onchange=()=>{
      const kept=omit.checked ? r.views-r.flags : r.views;
      text('remaining',n(kept)+(kept===1?' view':' views')+' · '+n(r.views-kept)+' hidden');
      $('remaining-fill').style.width=100*kept/r.views+'%';
    };
    omit.onchange();
  }
  let reach=r.reach?'We estimate '+r.reach+' distinct IP addresses across the burst.':
    'No address estimate is available for the whole burst.';
  if(r.peakReach)reach+=' The peak five minutes had an estimated '+r.peakReach+' distinct IP addresses.';
  if(r.reach||r.peakReach)reach+=' Two addresses can share one of '+(r.day>='2027-01-02'?'65,536':'4,096')+' counting slots, so the count is an estimate. '+
    'We group estimates in bands of 25 for privacy. These bands are not confidence intervals.';
  text('reach',reach+' A crawler can use many addresses, and a crowd can share one. These counts cannot measure people.');
  const h=r.health;
  text('impact',h?.samples?n(h.samples)+' homepage checks overlapped the burst. '+n(h.failures)+' failed and '+n(h.slow)+' were slow.'+
    (Number.isFinite(h.medianMs)?' Median time to headers was '+n(h.medianMs)+' ms.':'')+
    ' A sample cannot establish the cause of a problem.':'Unknown. No homepage check is available during this burst. Traffic counts alone cannot establish an outage.');
}
function story(){
  stop();position=0;text('copy-msg','');
  const r=current;
  for(const study of studies)show(study.id,r===study);
  show('story',Boolean(r)&&r.kind!=='study');
  if(!r||r.kind==='study')return;
  show('copy',!local);
  show('paper-copy',!local);
  if(local)$('paper-copy').removeAttribute('href');
  else $('paper-copy').href='./cases/'+r.id+'/';
  text('when',pretty(r.day)+(local?' · Peak ending '+localBursts.endTime(r):'')+' UTC · Tool burst · '+n(r.duration)+' min');
  text('name',r.name);
  const surge=$('surge'),pair=burstWindow.contrast(r);
  const context=burstWindow.context(r);
  surge.replaceChildren();
  const step=(title,value)=>{
    const box=el('div');box.append(el('span',title),el('strong',value));return box;
  };
  if(pair){
    const arrow=()=>{
      const item=el('span','→','surge-arrow');item.setAttribute('aria-hidden','true');return item;
    };
    if(context.before&&context.before.slot<-1)
      surge.append(step('Block starting '+(-context.before.slot*5)+' min before peak',context.before.value),arrow());
    surge.append(step('Previous 5 minutes',pair.before),arrow(),step('Peak 5 minutes',n(pair.peak)+' views'));
    if(!local&&!context.before)surge.append(el('small','The uninterrupted stretch leading to the peak starts with '+
      n(context.first)+' views. We don’t know whether traffic was quiet before that.','context-note'));
    surge.append(el('small',local?'Recorded in your file':pair.checked?'30 receiver checks passed in each block.':'Recorded totals only. Coverage was not independently checked.'));
  }else{
    surge.append(step('Peak 5 minutes',n(r.peak)+' views'),step('Busiest minute',n(r.peak1)+' views'),
      el('small','No confirmed figure for the previous five minutes. We can’t measure the size of the jump.'));
  }
  if(context.after)surge.append(el('small',context.after.value+
    ' in the block starting '+context.after.slot*5+' min after the peak began.','context-note'));
  text('lead',n(r.peak)+' of '+n(r.views)+' pageviews arrived in '+(r.duration<5?'under five minutes':'a single five-minute block')+'. That’s '+pct(r.peak,r.views)+' of the burst.');
  const stats=[[n(r.views),'Burst views'],[n(r.peak),'Peak five minutes'],[n(r.peak1),'Peak minute'],[r.reach||'—','Estimated distinct IPs']];
  $('readings').replaceChildren(...stats.map(([value,label])=>{
    const item=el('div',null);item.append(el('b',value),el('span',label));return item;
  }));
  show('share',Boolean(r.across));
  if(r.across){
    const share=pct(r.views,r.across);
    $('share-fill').style.width=share;text('share-percent',share);
    text('share-text',n(r.views)+' of '+n(r.across)+' tool views over the same '+n(r.duration)+' minutes. Site pages are excluded.');
  }
  caseClues(r);
  evidence(r);
  if(other===r)other=null;
  const compare=$('compare');
  compare.replaceChildren(new Option('Just this case',''));
  const eligible=cases.filter(c=>c!==r);
  for(const c of eligible){
    const suffix=local?localBursts.endTime(c)+' UTC':'case '+c.id.split('-').pop();
    const label=caseTitle(c)+' · '+suffix;
    compare.add(new Option(label,c.id));
  }
  compare.value=other?.id||'';
  compare.closest('.compare').hidden=eligible.length===0;
  comparison();
  const tail=$('case-end');tail.replaceChildren();
  if(local)tail.textContent='Local analysis · Private input · Excluded from the public archive';
  else{
    tail.append(link('https://coolcode.ca/'+r.tool+'/','Open '+r.name+' ↗'),' · ',link(idLink(r),'Permanent link'),' · ',link('#method','Methods'),' · ',link('#sources','Data'));
    tail.append(el('div',canonical(r),'print-link'));
  }
}
function choose(r,writeLink=true){
  current=r;
  if(writeLink&&!local)setHash(idLink(r));
  if(writeLink&&!local)warn('');
  for(const btn of $('cases').children)btn.setAttribute('aria-pressed',String(btn.dataset.case===current.id));
  story();
}
const httpSorts={requests:'requests',missing:'404s',redirects:'redirects'};
function rebuild(){
  const term=$('search').value.trim().toLocaleLowerCase('en-CA');
  const filter=$('filter').value;
  const menu=$('sort');
  for(const option of menu.options){
    if(option.value==='day')continue;
    const unavailable=['study','distributed'].includes(filter)||(filter==='http')!==Object.hasOwn(httpSorts,option.value);
    if(unavailable&&option.selected)menu.value='day';
    option.disabled=option.hidden=unavailable;
  }
  menu.disabled=['study','distributed'].includes(filter);
  const sort=menu.value;
  const extras=local?[]:studies;
  const found=robotCasebook.directory(cases,extras,term,filter,sort);
  text('case-count',n(found.length)+' / '+n(cases.length+extras.length));
  document.querySelector('.rail .nonempty').hidden=!found.some(r=>r.kind!=='study');
  const list=$('cases');list.replaceChildren();
  show('no-matches',!found.length);
  let empty='No matching files.';
  if(term&&!local&&filter==='all')empty+=' The archive covers qualifying pageview bursts, automatic HTTP cases, distributed opens and selected studies. Smaller spikes can go unlisted.';
  if(filter==='distributed'&&!distributedCount)empty='No distributed open cases have cleared the publication delay yet.';
  if(filter==='http'&&!httpCount)empty='No automatic HTTP cases have cleared the publication delay yet.';
  if(filter==='agents'&&!cases.some(robotWatchAgents))empty='No case has a published user-agent breakdown yet. The original five cases predate these counts.';
  if(filter==='network'&&!cases.some(hasNetwork))empty='No published network checks yet. The original cases predate collection. New cases need a supported crawler name and complete results.';
  if(local&&['network','agents'].includes(filter))empty='Imported CSV files contain counts only.';
  text('no-match-note',empty);
  if(!found.includes(current)){
    current=found[0]||null;
    if(!local&&(location.hash.startsWith('#case=')||studies.some(s=>idLink(s)===location.hash)))setHash(current?idLink(current):'#archive');
  }
  const max=Math.max(1,...cases.map(r=>r.peak));
  for(const r of found){
    const btn=el('button',null,'case');
    btn.dataset.case=r.id;btn.setAttribute('aria-pressed',String(current===r));
    const study=r.kind==='study';
    btn.append(el('span',pretty(r.day)+' · '+(local?localBursts.endTime(r)+' UTC':r.auto==='http'?'HTTP case':r.auto==='distributed'?'Growth case':study?'Sitewide study':'Tool burst'),'stamp'),el('strong',r.name));
    if(study){
      btn.classList.add('study-entry');
      if(r.auto==='http')btn.classList.add('http-entry');
      btn.append(el('small',r.title));
      if(filter==='http'&&httpSorts[sort]){
        btn.append(el('small',(r[sort]==null?'Unknown':n(Number(r[sort])))+' '+httpSorts[sort]));
      }
    }else{
      const agents=robotWatchAgents(r);
      btn.append(track(r.peak,max),el('small',n(r.peak)+' in 5 min · '+n(r.views)+' total'),el('small',labels[r.kind]+
        (agents?' · User agents':'')+(agents?.rows.some(a=>a.network)?' · Network check':'')));
    }
    btn.onclick=()=>{
      choose(r);
      const panel=$(study?r.id:'story');
      if(innerWidth<931||panel.getBoundingClientRect().top<0)panel.scrollIntoView({block:'start'});
    };
    list.append(btn);
  }
  if(current){
    const chosen=list.querySelector('[aria-pressed="true"]');
    const d=chosen.getBoundingClientRect(),l=list.getBoundingClientRect();
    if(d.y<l.y||d.bottom>l.bottom)list.scrollTop+=d.y-l.y-6;
    if(d.x<l.x||d.right>l.right)list.scrollLeft+=d.x-l.x-6;
  }
  story();
}
function clear(){
  $('filter').value='all';$('search').value='';$('sort').value='day';
}
$('clear').onclick=()=>{clear();rebuild();};
$('filter').onchange=rebuild;$('sort').onchange=rebuild;$('search').oninput=rebuild;
for(const button of document.querySelectorAll('#print, [data-study-print]')){
  button.onclick=()=>{stop();window.print();};
}
async function copyCase(){
  if(!current||local)return;
  const r=current,feedback=r.kind==='study'?$(r.id).querySelector('[data-study-feedback]'):$('copy-msg');
  try{
    await navigator.clipboard.writeText(canonical(r));
    if(r===current)feedback.textContent='Case link copied.';
  }catch{if(r===current)feedback.textContent=canonical(r);}
}
for(const button of document.querySelectorAll('#copy, [data-study-copy]'))button.onclick=copyCase;
// Prefer a recent case with direct screening so the visitor can test the
// headline against the recorded evidence. Never use a local import here.
function featureCase(){
  const jump=document.querySelector('.case-jump');
  jump.hidden=local;
  show('http-jump',!local);show('pw-jump',!local);show('probe-watch',!local);
  if(local){
    text('spike-intro','You’re looking at your own counts. They stay in this browser.');
    return;
  }
  const direct=robotCasebook.directory(cases,[],'','direct','day');
  const bursts=robotCasebook.directory(cases,[],'','bursts','day');
  // Lead with a checked jump when one is available. Otherwise keep an
  // observed case, favouring consecutive blocks on its date.
  const checked=bursts.find(r=>burstWindow.context(r).before)||
    bursts.find(r=>burstWindow.contrast(r)?.checked);
  const newest=direct[0]||bursts[0];
  const featured=checked||direct.find(r=>r.day===newest?.day&&burstWindow.contrast(r))||newest;
  if(!featured){
    text('spike-intro','Explore case files and check the evidence for automation.');
    return;
  }
  if(!current&&!location.hash)current=featured;
  const span=featured.duration<5?'under five minutes':'five minutes';
  $('spike-intro').replaceChildren(featured.name+' logged ',el('b',n(featured.peak)+' pageviews in '+span),
    ' on '+pretty(featured.day)+' UTC.');
  const pair=burstWindow.contrast(featured);
  const lead=burstWindow.context(featured).before;
  if(pair?.checked)$('spike-intro').replaceChildren(featured.name+' · '+pretty(featured.day)+' UTC. ',
    el('b',(lead?.value||pair.before)+' → '+n(pair.peak)+' views'),lead&&lead.slot<-1?
      ' in five-minute blocks starting '+(-lead.slot*5)+' minutes apart.':' in consecutive five-minute blocks.');
  jump.href=idLink(featured);
  jump.textContent='Inspect this spike ↓';
  jump.onclick=event=>{
    if(local||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.button)return;
    event.preventDefault();
    clear();
    current=featured;
    other=null;
    warn('');
    setHash(idLink(featured));
    rebuild();
    $('story').scrollIntoView({block:'start'});
    $('name').focus({preventScroll:true});
  };
}
function useData(list,label='',focus=''){
  local=Boolean(label);cases=list;
  // Leave the study readable in the static document if loading the archive fails.
  for(const study of studies)$('story').parentNode.append($(study.id));
  current=(local?cases:[...cases,...studies]).find(r=>r.id===focus)||null;
  show('case-guide',!local);
  if($('traffic-lens').childElementCount)show('traffic-lens',!local);
  if($('recent-distributed'))show('recent-distributed',!local);
  if($('recent-http'))show('recent-http',!local);
  for(const option of $('filter').querySelectorAll('[value="study"],[value="http"],[value="distributed"]'))option.hidden=option.disabled=local;
  other=null;clear();show('archive-ready',true);show('reset',local);show('go-back',local&&Boolean(archive));
  show('trends',!local&&Boolean(archive));
  show('crawlers',!local&&Boolean(archive));
  show('experiments',!local);show('behaviour',!local);show('requests',!local);show('downloads',!local);show('field-guide',!local);
  for(const feedback of document.querySelectorAll('[data-study-feedback]'))feedback.textContent='';
  featureCase();
  const written=studies.length-httpCount-distributedCount;
  text('archive-status',local?label:n(cases.length)+(cases.length===1?' tool burst':' tool bursts')+' · '+
    (httpCount?n(httpCount)+(httpCount===1?' HTTP case':' HTTP cases')+' · ':'')+
    (distributedCount?n(distributedCount)+(distributedCount===1?' growth case':' growth cases')+' · ':'')+
    n(written)+(written===1?' sitewide study':' sitewide studies')+' · Dates in UTC');
  show('load-error',false);
  warn(local?'Local results only. '+(archive?'This view cannot be shared by link.':'The public archive is currently unavailable.'):focus&&current?.id!==focus?'That case is unavailable. Showing the latest archive instead.':'');
  rebuild();
}
function route(){
  const id=location.hash.startsWith('#case=')?location.hash.slice(6):'';
  const study=studies.find(s=>location.hash===idLink(s));
  if((id||study)&&archive){
    useData(archive.cases,'',study?.id||id);
    $(study?study.id:'archive').scrollIntoView();
  }
  if(['#sources','#daily-method','#probe-method','#agent-method','#crawl-method','#distributed-method','#http-method','#coolcode-checks'].includes(location.hash))$(location.hash.slice(1)).open=true;
}
window.addEventListener('hashchange',route);
// These are documented examples. No question depends on an observed case or a visitor.
const questions=[
  {
    prompt:'You paste a link into Slack. Could the website get a request before anyone clicks?',
    choices:['Only after a click','Yes, for the preview','Only if someone forwards it'], correct:1,
    clue:'Slack can fetch part of the page to build a preview card. A request like that may never run the page counter, so a server and a pageview chart can tell different stories.',
    source:'How Slack previews links',url:'https://api.slack.com/robots'
  },
  {
    prompt:'Which of these names can mean someone asked ChatGPT to open a page?',
    choices:['GPTBot','OAI-SearchBot','ChatGPT-User'],correct:2,
    clue:'ChatGPT-User can follow a person’s request. OAI-SearchBot helps with search results. GPTBot gathers material that may be used to train models. The name alone cannot verify who sent a request.',
    source:'OpenAI’s crawler guide',url:'https://developers.openai.com/api/docs/bots'
  },
  {
    prompt:'A request comes from an address on OpenAI’s search crawler list. Can we tell from that alone whether it was gathering training data?',
    choices:['Yes, it must be for search','Yes, it must be for training','No, the lists overlap'],correct:2,
    clue:'Six of the 39 ranges on the OAI-SearchBot list also appeared on the GPTBot list when we compared them on December 25, 2026 UTC. A shared address can fit either name. The user agent adds a clue about the purpose.',
    source:'Compare OpenAI’s crawler descriptions and lists',url:'https://developers.openai.com/api/docs/bots'
  },
  {
    prompt:'Which kind of page can Googlebot visit?',
    choices:['Both mobile and desktop','Desktop only','Mobile only'],correct:0,
    clue:'Google uses two Googlebot crawlers. One simulates a phone, the other a desktop. Seeing a mobile browser description alone is a poor way to count people holding phones.',
    source:'Google’s guide to Googlebot',url:'https://developers.google.com/search/docs/crawling-indexing/googlebot'
  },
  {
    prompt:'A browser says Chrome and reports WebDriver control. Which label does Robot Watch use?',
    choices:['Chrome','WebDriver','Both'],correct:1,
    clue:'WebDriver lets software control a browser. A website test can use it to click buttons automatically. Robot Watch counts this signal once, even when the browser also names itself.',
    source:'How browsers report automation',url:'https://developer.mozilla.org/en-US/docs/Web/API/Navigator/webdriver'
  }
];
let quizIndex=0;
function question(){
  const q=questions[quizIndex],choices=$('choices'),answer=$('answer');
  text('quiz-count','Question '+(quizIndex+1)+' of '+questions.length);
  text('quiz-question',q.prompt);
  choices.replaceChildren();
  answer.replaceChildren();
  show('next-quiz',false);
  for(const [i,choice] of q.choices.entries()){
    const pick=el('button',choice);
    pick.onclick=()=>{
      if(answer.childElementCount)return;
      for(const option of choices.children)option.setAttribute('aria-disabled','true');
      choices.children[q.correct].classList.add('right');
      if(i!==q.correct)pick.classList.add('miss');
      answer.append(el('strong',(i===q.correct?'Correct · ':'Answer · ')+q.choices[q.correct]),
        el('p',q.clue),link(q.url,q.source));
      text('next-quiz',quizIndex===questions.length-1?'Play again':'Next question →');
      show('next-quiz',true);
    };
    choices.append(pick);
  }
}
$('next-quiz').onclick=()=>{
  quizIndex=(quizIndex+1)%questions.length;
  question();
  $('quiz-question').focus();
};
question();
show('quiz',true);
// Each trend only uses the released cases. Missing days are not reported as zeros.
let days=[];
const daySize=10;
function ledger(){
  const length=Number($('period').value);
  const {recent,previous,day,consecutive}=robotWatchPeriods(archive,length);
  const report=$('period-report');
  report.replaceChildren();
  if(!recent){
    const line=el('div',null,'row');
    line.append(el('strong',n(consecutive)+' of '+n(length*2)+' consecutive full days available'),
      track(consecutive,length*2),el('p','The comparison appears automatically when both periods are complete. '+(day?'Latest coverage report · '+pretty(day)+' UTC.':'')+' Partial days remain in the case files.','quiet'));
    report.append(line);
    return;
  }
  const span=r=>r.first===r.last?pretty(r.first):pretty(r.first)+' – '+pretty(r.last);
  report.append(el('p',span(recent)+' compared with '+span(previous)+' · UTC','quiet'));
  const readings=el('div',null,'readings');
  for(const [key,title] of [['count','Bursts'],['views','Burst views'],['tools','Tools affected'],['peak','Largest five-minute peak']]){
    const now=recent[key],was=previous[key],item=el('div');
    const change=now===was?'Unchanged':was===0?'Up from zero':(now>was?'↑ ':'↓ ')+pct(Math.abs(now-was),was);
    item.append(el('span',title),el('b',n(now)),el('span',change+' · previously '+n(was)));
    readings.append(item);
  }
  const evidence=r=>r.screened?n(r.flagged)+' flagged out of '+n(r.screened)+' screened':'No screened burst views';
  report.append(readings,el('p','Automation evidence · '+evidence(recent)+'. Previous period · '+evidence(previous)+'. Unscreened views remain unknown.'));
}
$('period').onchange=ledger;
function trend(){
  const end=days.length-page*daySize;
  const shown=days.slice(Math.max(0,end-daySize),end);
  const metric=$('history-metric').value;
  const max=Math.max(1,...days.map(d=>d[metric]||0));
  const graph=$('history');graph.replaceChildren();
  const probes=['medianMs','slow','failures'].includes(metric);
  const notes={
    minutes:'Scanned UTC minutes out of 1,440 per day.',
    flagged:'Tool-level automation flags in screened burst views only. Dashes indicate no published screening result.',
    medianMs:'Median time to homepage response headers in milliseconds, rounded to 50 ms. Only successful checks count.',
    slow:'Successful homepage checks taking at least two seconds. Sample counts can vary by day.',
    failures:'Homepage checks that failed or timed out. A failed check alone cannot establish an outage.'
  };
  text('history-note',notes[metric]||'Includes unresolved cases. Scanned minutes describe coverage for each day.');
  if(!shown.length)graph.append(el('p','No dates have been released yet.'));
  for(const r of shown){
    const line=el('div',null,'line');
    const value=r[metric];
    const context=probes?(r.samples==null?'No samples':n(r.samples)+' samples'):
      metric==='flagged'?(r.examined==null?'Unscreened':n(r.examined)+' screened'):
      (r.minutes==null?'Scan unknown':n(r.minutes)+' min scanned');
    line.append(el('span',pretty(r.day)),track(value,max),el('b',n(value)),
      el('span',context,'quiet small'));
    graph.append(line);
  }
  show('navigation',days.length>daySize);
  text('history-page',n(page+1)+' / '+n(Math.ceil(days.length/daySize)));
  $('later').disabled=page===0;$('earlier').disabled=end<=daySize;
}
$('earlier').onclick=()=>{page++;trend();};
$('later').onclick=()=>{page--;trend();};
$('history-metric').onchange=trend;
function grouped(list,key){
  const totals=new Map();
  for(const r of list){
    const id=r[key];const item=totals.get(id)||{name:id,cases:0,views:0,peak:0};
    item.cases++;item.views+=r.views;item.peak=Math.max(item.peak,r.peak||0);
    totals.set(id,item);
  }
  return totals;
}
function rank(id,list,metric,empty){
  const area=$(id);area.replaceChildren();area.className='rows';
  if(!list.length){area.append(el('p',empty,'quiet'));return;}
  const max=Math.max(...list.map(r=>r[metric]));
  for(const row of list.sort((a,b)=>b[metric]-a[metric]||a.name.localeCompare(b.name))){
    const item=el('div',null,'row'),line=el('div',null,'flex');
    if(id==='targets'){
      const target=link('#archive',row.name);
      target.onclick=()=>{clear();$('search').value=row.name;current=null;rebuild();};
      line.append(target);
    }else line.append(el('b',row.name));
    line.append(el('span',n(row[metric])+(metric==='cases'?(row.cases===1?' case':' cases'):' views')));
    item.append(line,track(row[metric],max));
    area.append(item);
  }
}
function targetRank(){
  rank('targets',[...grouped(archive.cases,'name').values()],$('target-metric').value,'No cases have been archived yet.');
}
$('target-metric').onchange=targetRank;
function crawlerActivity(){
  const model=robotWatchCrawlers,data=model.read(archive);
  const who=$('bot-name'),when=$('bot-day'),search=$('crawl-search');
  function options(field,group,values){
    if(!values.length)return;
    const part=el('optgroup');
    part.label=group;
    for(const [id,name] of values)part.append(new Option(name,id));
    field.append(part);
  }
  options(who,'Companies',[...model.groups.keys()].sort().map(v=>[v,v+' · all names']));
  options(who,'Reported names and signals',[...new Set(data.rows.map(r=>r.family))].sort().map(v=>[v,v]));
  options(when,'Single day',data.dates.map(v=>[v,pretty(v)]));
  const count=(x,word)=>n(x)+' '+word+(x===1?'':'s');
  const result=r=>r.checked?n(r.match)+' of '+n(r.checked)+' checks matched · '+pct(r.match,r.checked):'No public checks';
  let view;
  function showTools(){
    const root=$('crawl-tools'),term=search.value.toLocaleLowerCase('en-CA').trim();
    const tools=view.tools.filter(r=>(r.name+' '+r.tool).toLocaleLowerCase('en-CA').includes(term));
    show('crawl-find',view.tools.length>0);
    root.replaceChildren();
    root.scrollTop=0;
    if(!tools.length){
      root.append(el('p',view.tools.length?'No matching tool. Try a shorter name.':
        view.beforeChecks?'We began checking networks on '+pretty(model.firstChecks)+' UTC. Earlier reports cannot identify tools on matching networks.':
        'No public tool list for this selection. Some types of request never name tools here, including fetches on behalf of a user.','quiet'));
      return;
    }
    for(const r of tools){
      const row=el('div'),line=el('div',null,'flex');
      line.append(link('https://coolcode.ca/'+r.tool+'/',r.name),el('b',count(r.days,'day')));
      row.append(line,el('small',r.families.join(' · ')+' · Last shown '+pretty(r.latest)));
      root.append(row);
    }
  }
  function draw(){
    view=model.select(data,who.value,when.value);
    const {total,first,last}=view,valid=view.rows.length>0;
    show('crawl-index',valid);
    show('crawl-guide',who.value==='all'||who.value==='OpenAI');
    $('crawl-csv').disabled=!valid;
    const status=$('crawl-status');
    const name=who.value==='all'?who.selectedOptions[0].text:who.value;
    const period=when.selectedOptions[0].text;
    const range=first&&last?(first===last?pretty(last):pretty(first)+' – '+pretty(last))+' UTC':'';
    const choice=when.value===last?range:period;
    status.replaceChildren(el('strong',name+' · '+choice));
    if(view.names.length){
      const names=el('div','Names in this filter','crawl-names');
      for(const value of view.names)names.append(el('span',value));
      status.append(names);
    }
    if(range&&choice!==range)status.append(el('p',range));
    if(!valid){
      const note=view.waiting?'Waiting for the first daily figures. Collection began on '+pretty(model.firstReport)+
        ' UTC. That day can appear after 00:00 UTC on '+pretty(model.firstRelease)+', once the archive updates.':
        'No published counts for this selection. '+(data.rows.length?'Reset the filters to see all available reports.':'Coverage can be incomplete.');
      status.append(el('p',note,'crawl-message'),
        el('p','Each name needs at least ten reported tool views in one UTC day. Smaller counts stay private.'));
      return;
    }
    status.append(el('p',count(view.labels.length,'published label')+' across '+count(total.days,'day')+
      '. Each label needs at least ten tool views in a UTC day. Small counts can be hidden.'));
    const summary=$('crawl-summary');
    summary.replaceChildren();
    for(const [number,unit] of [[n(total.views),'Published tool views'],[n(total.days),'Days with a report'],
      [total.checked?pct(total.match,total.checked):'—',total.checked?n(total.match)+' of '+n(total.checked)+' checks matched':'No published checks'],
      [n(total.missing),'Views without a public check']]){
      const cell=el('div');
      cell.append(el('b',number),el('span',unit));
      summary.append(cell);
    }
    const board=$('bots'),daily=$('crawl-days');
    board.replaceChildren();daily.replaceChildren();
    board.scrollTop=daily.scrollTop=0;
    for(const r of view.labels){
      const button=el('button'),line=el('span',null,'flex');
      button.type='button';
      line.append(el('strong',r.name),el('b',count(r.views,'view')));
      button.append(line,track(r.views,view.labels[0].views),el('small',count(r.days,'day')+' · '+result(r)));
      button.onclick=()=>{who.value=r.name;draw();who.focus();};
      board.append(button);
    }
    const peak=view.daily.reduce((max,r)=>Math.max(max,r.views),0);
    for(const r of view.daily){
      const day=el('div'),line=el('div',null,'flex'),bar=el('div',null,'crawl-stack');
      const date=el(view.daily.length>1?'button':'b',pretty(r.name));
      if(view.daily.length>1){
        date.type='button';
        date.setAttribute('aria-label','Show only '+pretty(r.name)+' UTC');
        date.onclick=()=>{when.value=r.name;draw();when.focus();};
      }
      line.append(date,el('b',count(r.views,'view')));
      bar.setAttribute('aria-hidden','true');
      for(const v of [r.match,r.outside,r.missing]){
        const part=el('i');
        part.style.width=(100*v/peak)+'%';
        bar.append(part);
      }
      day.append(line,bar,el('small',r.checked?result(r)+' · '+n(r.outside)+' outside'+
        (r.missing?' · '+n(r.missing)+' without a public check':''):'No public checks for this day'));
      daily.append(day);
    }
    search.value='';
    showTools();
  }
  search.oninput=showTools;
  who.onchange=when.onchange=draw;
  $('crawl-clear').onclick=()=>{when.value=who.value='all';draw();};
  $('crawl-csv').onclick=()=>{
    if(!view.rows.length)return;
    const csv=new Blob([model.csv(view)],{type:'text/csv;charset=utf-8'});
    const a=el('a');
    a.href=URL.createObjectURL(csv);
    a.download='robot-watch-'+view.first+'-to-'+view.last+'.csv';
    try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
  };
  draw();
}
const responseLabels={
  malformed:'Malformed path',repository:'Code repository',config:'Configuration or credentials',
  discovery:'Sitemap or discovery file',hidden:'Other hidden file',backup:'Backup or export',
  cms:'Publishing platform',admin:'Sign-in or admin',api:'API',script:'Server script',
  asset:'Page asset',data:'Data or document',page:'Other page',
};
function signalList(id,scope,unit,days){
  const root=$(id);
  root.replaceChildren();
  if(!scope.days){
    root.append(el('p','No coverage for these dates.','signal-note'));
    return;
  }
  const security=id==='firewall-data',category=id==='category-data';
  const headline=el('p',null,'signal-count');
  headline.append(el('b',n(scope.total)),el('span',unit));
  root.append(headline);
  if(scope.unclassified!==null)root.append(el('p',n(scope.unclassified)+' without a category.','quiet'));
  if(scope.items.length){
    const list=el('div',null,'crawl-list');
    for(const [kind,value] of scope.items){
      const name=id==='response-data'?({server:'5xx · Server errors',client:'Other 4xx',other:'Other errors'}[kind]||
        '404 · '+responseLabels[kind]):kind;
      const row=el('div'),line=el('div',null,'flex');
      line.append(el('span',name),el('b',n(value)));
      row.append(line,track(value,scope.items[0][1]));
      list.append(row);
    }
    root.append(list);
  }
  const info=[n(scope.days)+' of '+n(days)+(days===1?' day':' days')+' covered'];
  if(scope.partial)info.push(n(scope.partial)+' partial');
  if(scope.sampled)info.push(security?'May be sampled':'Includes estimates');
  if(scope.withheld)info.push('Some daily totals withheld');
  if(scope.total===null&&!scope.withheld)info.push(category?'No published category for this selection':'No published count');
  root.append(el('p',info.join(' · '),'signal-note'));
}
function demoCrawl(){
  const input=$('extra-pages');
  function draw(){
    const extra=Number(input.value);
    const {requests,visits,opens}=robotWatchRequests.example(extra);
    text('extra-count',n(extra));
    const out=$('crawl-result');
    out.replaceChildren();
    for(const [amount,unit] of [[requests,'HTTP requests'],[visits,visits===1?'Cloudflare visit':'Cloudflare visits'],[opens,'Filtered open']]){
      const value=el('span');
      value.append(el('b',n(amount)),unit);
      out.append(value);
    }
  }
  input.oninput=draw;
  draw();show('crawl-demo',true);
}

function compareDays(http){
  const first='2026-12-25',when=$('comparison-day'),wait=$('comparison-wait');
  const rows=robotWatchRequests.comparisons(archive?.coverage||[],http);
  if(!archive)wait.textContent='The browser archive could not be loaded. Try again later.';
  else if(!rows.some(r=>r.day===first)&&Date.now()>=Date.parse('2026-12-28T00:00Z'))
    wait.textContent='No December 25 comparison has been published. A missing day can mean a delayed update, incomplete coverage or a withheld count.';
  if(!rows.length)return;
  show('comparison-wait',!rows.some(r=>r.day===first));
  show('comparison-choice',true);
  for(const {day} of rows)when.add(new Option(pretty(day),day));
  if(rows.some(r=>r.day===first))when.value=first;
  function draw(){
    const r=rows.find(r=>r.day===when.value),lead=r.lead;
    const scope=r.day===first?'From 07:09:07 to midnight UTC. The first browser minute starts seven seconds earlier.':'Full UTC day.';
    text('comparison-window',pretty(r.day)+' · '+scope+(r.sampled?' HTTP requests include estimates.':''));
    const network=$('comparison-network'),browser=$('comparison-browser');
    network.replaceChildren(el('span','Cloudflare','eyebrow'),el('b',n(r.requests)+' HTTP requests'),
      track(r.named,r.requests),el('p',n(r.named)+' ('+pct(r.named,r.requests)+') carried published crawler names or automation signals. The rest can include bots too.'));
    browser.replaceChildren(el('span','CoolCode counter','eyebrow'),el('b',n(r.views)+' reported pageviews'),
      track(r.opens,r.views),el('p',n(r.opens)+' ('+pct(r.opens,r.views)+') counted as filtered opens before burst and distributed crawl checks. '+
        (r.flagged===undefined?'The split for automation is unavailable.':n(r.flagged)+' pageviews showed signs of automation.')+
        ' Refreshes and unknown navigation types also stay out of opens.'));
    show('comparison-clue',Boolean(lead));
    show('comparison-jump',Boolean(lead));
    if(!lead)return;
    const clue=$('comparison-clue');
    clue.replaceChildren(el('b',lead.name+' led the published names. '),
      n(lead.requests)+' requests carried that name ('+pct(lead.requests,r.requests)+' of all HTTP requests).');
    if(lead.missing!=null)clue.append(' Of those, '+n(lead.missing)+' returned a 404.');
    if(r.tool)clue.append(' The busiest published tool for that name was ',link('/'+r.tool.id+'/',r.tool.name),
      ' with '+n(r.tool.requests)+' requests for its pages and files.');
    text('comparison-jump','Inspect '+lead.name+' on '+pretty(r.day)+' ↓');
    $('comparison-jump').onclick=()=>{
      $('request-name').value=lead.id;
      $('request-day').value=r.day;
      $('request-name').dispatchEvent(new Event('change'));
      setHash('#requests');
      $('requests').scrollIntoView();
      $('request-name').focus({preventScroll:true});
    };
  }
  when.onchange=draw;
  draw();show('comparison-reading',true);
}

const formatBytes=value=>{
  if(value==null)return '—';
  const unit=Math.min(4,Math.max(0,Math.floor(Math.log10(value||1)/3)));
  return (value/1000**unit).toLocaleString('en-CA',{maximumFractionDigits:2})+' '+['B','kB','MB','GB','TB'][unit];
};
function inspectHttp(name,day='all'){
  const who=$('request-name');
  who.value=name;$('request-day').value=day;
  who.dispatchEvent(new Event('change'));
  setHash('#requests');$('request-filters').scrollIntoView();
  who.focus({preventScroll:true});
}
function monitorStudy(){
  const metric=$('study-metric');
  function draw(){
    const unit=Number(metric.value),bars=$('study-bars');
    bars.replaceChildren();
    for(const [label,rounds] of [['Observed',17],['Replay',4]]){
      const line=el('div',null,'flex');
      line.append(el('span',label),el('b',n(rounds*unit)));
      bars.append(line,track(rounds,17));
    }
    bars.append(el('b',n(13*unit)+' fewer in the replay · 76.5%'));
  }
  metric.onchange=draw;draw();
}
function transferDemo(){
  const range=$('transfer-reuse'),root=$('transfer-example');
  function draw(){
    const {checks,other}=robotWatchGuide.simulate(Number(range.value));
    text('transfer-value',range.value+' of 100');
    root.replaceChildren();
    for(const [label,r] of [['Checks',checks],['Crawler',other]]){
      const line=el('div');
      line.append(el('b',label+' · '+formatBytes(r.bytes)),el('span',n(r.requests)+' requests'));
      root.append(line,track(r.bytes,100000000));
    }
    text('transfer-answer',(checks.bytes>other.bytes?'Checks transfer more':'The crawler transfers more')+
      ' data. The request counts stay the same.');
  }
  range.oninput=draw;draw();
}
function transfers(source){
  const {own,others,history:series}=robotWatchGuide;
  const compare=$('transfer-name'),metric=$('transfer-metric'),bars=$('transfer-bars');
  monitorStudy();transferDemo();
  if(!source.last||!source.families.size){
    text('transfer-status',!source.first?'The HTTP archive is unavailable.':
      (source.last?'No published names yet.':'The earliest release date is '+pretty(source.release)+' UTC.')+
      ' The graph uses published summaries after a delay of at least 24 hours.');
    $('transfer-demo').open=true;return;
  }
  show('transfer-status',false);show('transfer-live',true);
  for(const label of [others,...source.names])compare.add(new Option(label,label));
  if(source.names.includes('ShapBot'))compare.value='ShapBot';
  let offset=0,selected=null;
  function detail(row){
    const {packet,checks,other,day}=row;
    const root=$('transfer-detail'),drill=$('transfer-drill'),jobs=$('transfer-jobs');
    root.replaceChildren(el('h3',pretty(day)+' UTC'));
    drill.replaceChildren();jobs.replaceChildren();
    if(!packet){root.append(el('p','No archive entry for this date.'));return;}
    const coverage=[packet.partial?'Partial day':'',packet.sampled?'Estimates from sampling':''].filter(Boolean);
    if(coverage.length)root.append(el('p',coverage.join(' · '),'quiet'));
    for(const [label,entry] of [[own,checks],[compare.value,other]]){
      const cell=el('div',null,'transfer-reading');
      cell.append(el('b',label));
      if(entry){
        cell.append(el('span',n(entry.requests)+' requests · '+formatBytes(entry.bytes)));
        if(entry.bytes!=null)cell.append(el('small',formatBytes(entry.bytes/entry.requests)+' per request on average'));
        if(label!==others){
          const button=el('button','Inspect '+label);
          button.onclick=()=>inspectHttp(label,day);
          drill.append(button);
        }
      }else cell.append(el('span','No published count'));
      root.append(cell);
    }
    if(checks?.bytes!=null&&other?.bytes!=null&&(checks.requests-other.requests)*(checks.bytes-other.bytes)<0){
      root.append(el('p',(checks.bytes>other.bytes?own:compare.value)+' used more data despite fewer requests.','transfer-twist'));
    }
    if(!checks)return;
    if(!packet.checks.length){
      jobs.append(el('p','No published breakdown by test for this date.','quiet small'));return;
    }
    const ranks=[...packet.checks].sort((a,b)=>b[metric.value]-a[metric.value]);
    jobs.append(el('h4','Which checks ran on '+pretty(day)+'?'));
    jobs.append(el('p','Bars compare '+metric.selectedOptions[0].text.toLowerCase()+' across published jobs.','quiet small'));
    if(packet.checksPartial)jobs.append(el('p','Job labels cover only part of this day.','quiet'));
    for(const r of ranks){
      const cell=el('div',null,'transfer-job');
      cell.append(el('b',r.job),track(r[metric.value],ranks[0][metric.value]),
        el('span',n(r.requests)+' requests · '+formatBytes(r.bytes)));
      jobs.append(cell);
    }
  }
  function draw(){
    const rows=series(source,compare.value,offset),key=metric.value;
    const fmt=value=>key==='bytes'?formatBytes(value):n(value);
    const top=Math.max(0,...rows.flatMap(d=>[d.checks?.[key]||0,d.other?.[key]||0]));
    bars.replaceChildren();
    text('transfer-range',metric.selectedOptions[0].text+' · UTC · '+(top?'scale 0 to '+fmt(top):'no positive readings'));
    text('transfer-first',pretty(rows[0].day));text('transfer-last',rows.length>1?pretty(rows.at(-1).day):'');
    text('transfer-label',compare.value);
    $('transfer-older').disabled=rows[0].day===source.first;
    $('transfer-newer').disabled=!offset;
    function choose(i){
      selected=rows[i].day;
      [...bars.children].forEach((button,j)=>button.setAttribute('aria-pressed',String(j===i)));
      detail(rows[i]);
    }
    rows.forEach((r,i)=>{
      const button=el('button'),labels=[pretty(r.day)+' UTC',metric.selectedOptions[0].text];
      if(r.packet?.partial){button.className='partial';labels.push('partial day');}
      if(r.packet?.sampled)labels.push('estimate');
      for(const [label,entry] of [[own,r.checks],[compare.value,r.other]]){
        const value=entry?.[key],stem=el('span');
        labels.push(label+' '+(value!=null?fmt(value):'unavailable'));
        if(value>0)stem.style.height=(100*value/top)+'%';
        else stem.textContent=value===0?'0':'–';
        button.append(stem);
      }
      button.title=labels.join(' · ');button.setAttribute('aria-label',button.title);
      button.onclick=()=>choose(i);
      button.onkeydown=e=>{
        const step={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:rows.length-1}[e.key];
        if(Number.isInteger(step)&&rows[step]){e.preventDefault();choose(step);bars.children[step].focus();}
      };
      bars.append(button);
    });
    const current=rows.findIndex(r=>r.day===selected);
    const latest=rows.findLastIndex(r=>r.checks?.[key]!=null&&r.other?.[key]!=null);
    choose(current>=0?current:latest>=0?latest:rows.length-1);
  }
  compare.onchange=()=>{selected=null;draw();};metric.onchange=draw;
  $('transfer-older').onclick=()=>{offset+=14;draw();};
  $('transfer-newer').onclick=()=>{offset-=14;draw();};
  draw();
}
function showGuide(source){
  const query=$('guide-query'),filter=$('guide-filter'),root=$('guide-entries');
  const {directory,match}=robotWatchGuide;
  const size=5;
  let start=0,guide;
  function draw(){
    const list=match(guide.items,query.value,filter.value);
    const end=Math.min(start+size,list.length);
    text('guide-page',list.length===1?'1 match':list.length?n(start+1)+'–'+n(end)+' of '+n(list.length)+' matches':'No matches. Try another name or clear the filters.');
    show('guide-nav',list.length>size);
    $('guide-prev').disabled=!start;
    $('guide-next').disabled=end===list.length;
    root.replaceChildren();
    for(const r of list.slice(start,end)){
      const item=el('article'),name=el('div'),stamp=el('div'),seen=el('div');
      name.append(el('h3',r.name),el('span',r.operator+' · '+r.category));
      stamp.append(el('b','Radar archive'),el('span','Listed here since '+pretty(r.first)));
      if(Number.isSafeInteger(r.patternCount)&&r.patternCount>=0)name.append(el('small',
        r.patternCount===0?'No user-agent pattern listed':n(r.patternCount)+' listed user-agent '+(r.patternCount===1?'pattern':'patterns')));
      if(r.changed!==r.first)stamp.append(el('span','Updated '+pretty(r.changed)));
      seen.append(el('b','CoolCode HTTP'));
      if(r.days){
        seen.append(el('span',r.days===1?'One public day · '+pretty(r.firstHere):
          n(r.days)+' public days · '+pretty(r.firstHere)+' – '+pretty(r.lastHere)));
        const button=el('button','Peak · '+n(r.peak.requests)+' requests on '+pretty(r.peak.day)+
          (r.peak.partial?' · partial':'')+(r.peak.sampled?' · estimate':'')+' ↓');
        button.onclick=()=>inspectHttp(r.name,r.peak.day);seen.append(button);
      }else seen.append(el('span',source.last?'No public count under this exact name':'No HTTP history available yet'));
      item.append(name,stamp,seen);root.append(item);
    }
  }
  function reset(value=''){query.value=value;filter.value='all';start=0;draw();}
  async function load(){
    try{
      guide=directory(source,await read('/radarscope/data/directory.json'));
      text('guide-status',n(guide.items.length)+' names in this edition · '+pretty(guide.date)+
        ' UTC · '+n(guide.items.filter(r=>r.days).length)+' matching published names'+(source.last?' through '+pretty(source.last)+' UTC':''));
      const group=el('optgroup');group.label='Purpose';
      for(const category of [...new Set(guide.items.map(r=>r.category))].sort())group.append(new Option(category,category));
      filter.append(group);
      for(const name of ['ShapBot','OpenAI','Google','Anthropic']){
        if(!match(guide.items,name,'all').length)continue;
        const button=el('button',name);button.onclick=()=>reset(name);$('guide-chips').append(button);
      }
      query.oninput=filter.onchange=()=>{start=0;draw();};
      $('guide-reset').onclick=()=>{reset();query.focus();};
      $('guide-prev').onclick=()=>{start-=size;draw();$('guide-page').scrollIntoView({block:'center'});};
      $('guide-next').onclick=()=>{start+=size;draw();$('guide-page').scrollIntoView({block:'center'});};
      show('guide-controls',true);
      reset();
    }catch{
      text('guide-status','The latest directory is unavailable. You can still explore published HTTP requests below.');
    }
  }
  // Large shared snapshot. Avoid loading it when someone only visits a case.
  if(!('IntersectionObserver' in window)){load();return;}
  const observer=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();load();}
  },{rootMargin:'100px'});
  observer.observe($('field-guide'));
}

// The airport study is individually reviewed. New daily runs contain no
// record positions, start times or per-minute data.
function showRuns(view,inspect) {
  const rows=view.runs, root=$('run-list');
  const order=$('run-sort'),limit=6;
  const count=view.runDays;
  const span=view.daily.length+view.gaps;
  let take=limit;
  function draw(){
    const results=rows.filter(r=>order.value!=='ordered'||r.ordered);
    results.sort((a,b)=>order.value==='largest'?b.distinct-a.distinct||b.day.localeCompare(a.day):
      b.day.localeCompare(a.day)||b.distinct-a.distinct);
    const coverage=n(count)+' of '+n(span)+' UTC '+(span===1?'day':'days')+' checked';
    const parts=[coverage];
    if(view.runPartial)parts.push(n(view.runPartial)+' partial');
    if(view.runSampled)parts.push('Includes sampled traffic');
    text('run-coverage',count?parts.join(' · ')+'. '+(results.length?
      n(results.length)+(results.length===1?' published run.':' published runs.'):'No matching run was published for this selection.'):
      'No detector coverage in this selection. We can’t tell whether a run happened.');
    root.replaceChildren();
    const peak=results.reduce((a,r)=>Math.max(a,r.distinct),1);
    for(const r of results.slice(0,take)){
      const line=el('li'), heading=el('div',null,'flex');
      const pick=el('button',r.family+' · '+pretty(r.day));
      pick.onclick=()=>inspect(r.family,r.day);
      heading.append(link('https://coolcode.ca/'+r.tool+'/',r.name),pick);
      line.append(heading,track(r.distinct,peak),el('strong','At least '+n(r.distinct)+' different records'),
        el('span',' · '+n(r.requests)+' requests in '+n(r.minutes)+' minutes'));
      if(r.ordered)line.append(el('span','Airport directory order','order-flag'));
      root.append(line);
    }
    show('run-more',results.length>take);
    $('run-more').onclick=()=>{take+=12;draw();};
  }
  order.onchange=()=>{take=limit;draw();};
  show('run-switch',!!rows.length);
  draw();
}

function requestActivity(data){
  const model=robotWatchRequests;
  const who=$('request-name'),when=$('request-day'),status=$('request-status');
  compareDays(data);
  if(!data.last){
    const late=Date.now()-Date.parse(data.release)>=86400000;
    status.replaceChildren(el('strong',late?'The first release is delayed':'Waiting for the first public day'),
      el('p','Collection began on '+pretty(data.first)+' UTC. The earliest release date is '+pretty(data.release)+
        ' UTC. We wait at least 24 hours after each day closes. Each name needs ten requests in a single day.'),
      el('p','The charts below will fill in as days are released. A missing figure does not mean zero.'));
    return;
  }
  const groups=robotWatchCrawlers.groups;
  for(const [company,names] of groups){
    if(names.some(name=>data.labels.includes(name)))who.add(new Option(company+' · all names',company));
  }
  for(const label of data.labels)who.add(new Option(label,label));
  for(const {day} of data.days)when.add(new Option(pretty(day),day));
  show('request-filters',true);
  for(const [button,name] of [['show-shapbot','ShapBot'],['show-checks','CoolCode checks']]){
    show(button,data.labels.includes(name));
    $(button).onclick=()=>{who.value=name;when.value='all';draw();who.focus();};
  }
  who.disabled=!data.labels.length;
  let view;
  const dayCount=x=>n(x)+(x===1?' day':' days');
  function list(id,items,field){
    const root=$(id),peak=Math.max(1,...items.map(r=>r.requests||0));
    root.replaceChildren();root.scrollTop=0;
    for(const r of items){
      const row=el('div'),line=el('div',null,'flex');
      const target=field?el('button',r.day?pretty(r.day):r.name):link('https://coolcode.ca/'+r.id+'/',r.name);
      if(field)target.onclick=()=>{field.value=r.id||r.day;draw();field.focus();};
      line.append(target,el('b',r.requests?n(r.requests)+' requests':'—'));
      const bar=track(r.requests||0,peak);
      if(r.missing){
        const portion=el('i',null,'request-404');
        portion.style.width=(100*r.missing/r.requests)+'%';
        bar.firstElementChild.append(portion);
      }
      row.append(line,bar);
      const notes=r.day?[r.partial?'Partial day':'',r.sampled?'Sampled':'']:[dayCount(r.days)];
      if(r.large!=null)notes.push(n(r.large)+' for watched files');
      if(r.missing!=null)notes.push(n(r.missing)+' returned 404');
      if(!r.requests)notes.push('No published count');
      row.append(el('small',notes.filter(Boolean).join(' · ')));
      root.append(row);
    }
    if(!items.length)root.append(el('p','No tool counts qualified for publication.','quiet'));
  }
  function draw(){
    const labels=who.value==='all'?[]:groups.get(who.value)||[who.value];
    view=model.select(data,labels,when.value);
    showRuns(view,(family,day)=>{
      who.value=family;when.value=day;draw();who.focus();
    });
    robotWatchPatterns.renderPatterns($('request-patterns'),view,(family,day)=>{
      who.value=family;when.value=day;draw();who.focus();
    });
    const range=(view.first===view.last?'':pretty(view.first)+' – ')+pretty(view.last)+' UTC';
    const valid=!!view.rows.length;
    status.replaceChildren(el('strong',who.selectedOptions[0].text+' · '+range));
    if(groups.has(who.value))status.append(el('p','Names in this filter · '+labels.join(', ')));
    const notes=[];
    if(Date.now()-Date.parse(data.last)>4*86400000)notes.push('The public archive is behind. Latest release covers '+pretty(data.last)+' UTC.');
    if(view.sampled)notes.push('Includes estimates from sampled traffic.');
    if(view.partial)notes.push(dayCount(view.partial)+' with partial coverage.');
    if(view.gaps)notes.push(dayCount(view.gaps)+' missing from the archive.');
    if(notes.length)status.append(el('p',notes.join(' ')));
    const span=view.daily.length+view.gaps;
    text('request-scope',labels.length?who.selectedOptions[0].text:'All site traffic');
    signalList('category-data',view.verification,'requests with a published category',span);
    signalList('response-data',view.responses,'published error responses',span);
    signalList('firewall-data',view.firewall,'published events',span);
    $('request-csv').disabled=!valid;
    show('request-results',valid);
    show('request-summary',valid);
    show('http-finding',!!view.peak);
    if(!valid){
      status.append(el('p','No public figures in the name chart for this selection. A name needs at least ten requests on one UTC day. The Cloudflare summaries below have separate coverage.'));
      return;
    }
    const summary=$('request-summary');
    summary.replaceChildren();
    for(const [value,unit] of [[view.total,'Named requests'],[view.active,'Days with counts'],
      [view.missing,'404 responses'],[view.large,'Watched file requests']]){
      const cell=el('div');
      cell.append(el('b',n(value)),el('span',unit));summary.append(cell);
    }
    const peak=view.peak;
    if(peak){
      show('request-peak',when.value!==peak.day||who.value!==peak.family);
      $('request-peak').onclick=()=>{who.value=peak.family;when.value=peak.day;draw();who.focus();};
      const qualifier=[peak.sampled?'estimate':'',peak.partial?'partial day':''].filter(Boolean).join(', ');
      text('http-example','On '+pretty(peak.day)+' UTC, '+n(peak.missing)+' of '+n(peak.requests)+
        ' requests using the name '+peak.family+' returned “404 Not Found”'+(qualifier?' ('+qualifier+')':'')+
        '. That’s '+pct(peak.missing,peak.requests)+' for that name on that day.');
      const top=view.peakCategory.items[0],untagged=view.peakCategory.unclassified;
      show('http-category',!!top||!!untagged);
      if(top||untagged){
        const tags=top?n(top[1])+' requests carrying that name in “'+top[0]+'”':
          n(untagged)+' requests carrying that name without a verified category';
        const limits=[view.peakCategory.sampled?'estimate':'',view.peakCategory.partial?'partial day':''].filter(Boolean);
        text('http-category','Cloudflare’s separate tally for that day shows '+tags+
          (limits.length?' ('+limits.join(', ')+')':'')+'. We can’t tell which of those returned 404.');
      }
    }
    list('request-labels',view.families,who);
    list('request-dates',view.daily,when);
    list('request-tools',view.tools);
  }
  who.onchange=when.onchange=draw;
  $('request-clear').onclick=()=>{when.value=who.value='all';draw();};
  $('request-csv').onclick=()=>{
    const a=el('a');
    a.href=URL.createObjectURL(new Blob([model.csv(view)],{type:'text/csv;charset=utf-8'}));
    a.download='robot-requests-'+view.first+'-to-'+view.last+'.csv';
    try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
  };
  draw();
  if(archive)fieldNotes(data);
}
function fieldNotes(http){
  const all=robotCasebook.log(archive.cases,http?.rows);
  const select=$('field-kind'),entries=$('field-entries');
  const titles={again:'Repeat tool',minute:'One-minute rush',flag:'All flagged',missing:'404s',large:'Watched files'};
  let offset=0;
  function draw(){
    const rows=all.filter(r=>select.value==='all'||r.kind===select.value);
    entries.replaceChildren();
    for(const r of rows.slice(offset,offset+4)){
      const target=link(r.id?idLink(r):'#requests','');
      const stamp=el('span',pretty(r.day),'stamp');
      stamp.append(el('small',titles[r.kind]));
      const body=el('span');
      body.append(el('b',r.name+' '));
      const amount=n(r.part)+' of '+n(r.total);
      if(r.kind==='again')body.append('had another burst. The previous one was on '+pretty(r.last)+'.');
      if(r.kind==='flag')body.append('showed automation signals on all '+n(r.total)+' reported views in this burst.');
      if(r.kind==='minute')body.append('got '+amount+' views in one minute ('+pct(r.part,r.total)+').');
      if(!r.id){
        body.append('· '+amount+' requests '+(r.kind==='missing'?'returned a 404':'were for watched files')+
          ' ('+pct(r.part,r.total)+').'+(r.partial?' Partial day.':'')+(r.sampled?' Sampled estimate.':''));
        target.onclick=()=>{
          $('request-name').value=r.name;$('request-day').value=r.day;
          $('request-name').dispatchEvent(new Event('change'));
        };
      }
      target.append(stamp,body,el('b','→'));entries.append(target);
    }
    if(!rows.length)entries.append(el('p',['large','missing'].includes(select.value)&&!http?.rows.length?
      'No published HTTP names yet. See HTTP requests for coverage.':'No published observations match this selection.','quiet'));
    show('field-pages',rows.length>4);
    text('field-page',n(offset+1)+'–'+n(Math.min(rows.length,offset+4))+' of '+n(rows.length));
    $('field-older').disabled=offset+4>=rows.length;
    $('field-newer').disabled=!offset;
  }
  select.onchange=()=>{offset=0;draw();};
  $('field-older').onclick=()=>{offset+=4;draw();};
  $('field-newer').onclick=()=>{offset=Math.max(0,offset-4);draw();};
  draw();
}
function profiles(){
  const picker=$('profile-tool'),metric=$('profile-metric'),graph=$('profile-graph');
  const tools=new Map(archive.cases.map(r=>[r.tool,r.name]));
  for(const [id,name] of [...tools].sort((a,b)=>a[1].localeCompare(b[1])))picker.add(new Option(name,id));
  const limit=10;
  let offset=0;
  const keys={
    minute:'Busiest minute ÷ burst views',five:'Busiest five minutes ÷ burst views',
    flag:'Flagged views ÷ burst views. A dash means screening was incomplete or unavailable.',
    time:'Minutes from first through last view',pace:'Burst views ÷ minutes'
  };
  function drawRows(){
    const key=metric.value;
    const {shown,scale,count,pair}=robotCasebook.profiles(archive.cases,picker.value,key,offset,limit);
    const label=s=>!s?'—':key==='time'?n(s.value)+' min':key==='pace'?s.value.toFixed(1)+' / min':pct(s.part,s.total);
    const note=$('profile-note');
    note.replaceChildren();
    const single=shown.find(r=>r.score);
    if(pair){
      const [latest,earlier]=pair;
      note.append(el('b',latest.name+' appeared again. '),
        metric.selectedOptions[0].text+' went from ',
        link(idLink(earlier),label(earlier.score)+' on '+pretty(earlier.day)),' to ',
        link(idLink(latest),label(latest.score)+' on '+pretty(latest.day)),'.');
      if(key==='minute')note.append(' That’s '+n(earlier.peak1)+' of '+n(earlier.views)+' views in the first burst and '+n(latest.peak1)+' of '+n(latest.views)+' in the second.');
    }else if(single){
      note.append(link(idLink(single),single.name+' · '+pretty(single.day)), ' — '+n(single.views)+' views in '+n(single.duration)+' min. '+metric.selectedOptions[0].text+' · '+label(single.score)+'.');
    }else note.append(count?'No complete readings for this selection.':'No bursts have been published yet.');
    text('profile-key','Newest first · UTC · '+keys[key]);
    graph.replaceChildren();
    for(const r of shown){
      const row=link(idLink(r),'');
      const heading=el('span',null);
      heading.append(el('strong',r.name),el('small',pretty(r.day)+' · '+n(r.views)+' views'));
      row.append(heading,track(r.score?.value,scale),el('b',label(r.score)));
      if(pair?.includes(r))row.className='recurring';
      if(!r.score)row.classList.add('no-score');
      else if(!['pace','time'].includes(key))row.append(el('small',n(r.score.part)+' of '+n(r.score.total),'fraction'));
      graph.append(row);
    }
    show('profile-pager',count>limit);
    $('profile-earlier').disabled=offset+limit>=count;
    $('profile-later').disabled=!offset;
    text('profile-count',n(offset+1)+'–'+n(offset+shown.length)+' of '+n(count));
  }
  picker.onchange=metric.onchange=()=>{offset=0;drawRows();};
  $('profile-earlier').onclick=()=>{offset+=limit;drawRows();};
  $('profile-later').onclick=()=>{offset=Math.max(0,offset-limit);drawRows();};
  drawRows();
}
function showArchive(){
  const daily=grouped(archive.cases,'day');
  for(const d of archive.coverage){
    const row=daily.get(d.day)||{name:d.day,cases:d.minutes?0:null,views:d.minutes?0:null,peak:null};
    row.minutes=d.minutes;daily.set(d.day,row);
  }
  for(const r of archive.cases){
    if(r.kind!=='direct')continue;
    const row=daily.get(r.day);
    row.examined=(row.examined||0)+r.checked;
    row.flagged=(row.flagged||0)+r.flags;
  }
  for(const sample of archive.health){
    const row=daily.get(sample.day);
    if(row)Object.assign(row,sample);
  }
  const ordered=[...daily.keys()].sort();
  // Leave explicit gaps between observation days instead of implying a quiet day.
  if(ordered.length>1){
    const start=Date.parse(ordered[0]),end=Date.parse(ordered.at(-1));
    if(end-start<86400000*20000){
      for(let t=start;t<end;t+=86400000){
        const day=new Date(t).toISOString().slice(0,10);
        if(!daily.has(day))daily.set(day,{name:day,cases:null,views:null,peak:null});
      }
    }
  }
  days=[...daily.values()].map(r=>({...r,day:r.name})).sort((a,b)=>dates(b,a));
  if(days.length)text('trend-range',pretty(days[0].day)+' – '+pretty(days.at(-1).day)+' UTC');
  const checks=$('health');
  if(archive.health.length){
    const totals=archive.health.slice().sort(dates);
    const rows=totals.map(r=>[pretty(r.day),n(r.samples),n(r.failures),n(r.slow),n(r.medianMs)]);
    const tab=makeTable('Daily homepage checks',['UTC day','Samples','Failed','Slow','Median (ms)'],rows);
    tab.tabIndex=0;checks.append(tab);
  }else checks.append(el('p','No independent homepage samples have been published yet. Earlier bursts have no service reading.','quiet'));
  text('updated','Archive updated '+pretty(archive.updated)+' UTC. '+n(archive.cases.length)+' published tool bursts.');
  profiles();fieldNotes(null);ledger();trend();targetRank();crawlerActivity();
}
function library(entries){
  if(!Array.isArray(entries)||!entries.length)return;
  const list=$('library-list');list.replaceChildren();
  for(const r of entries){
    if(!r.url.startsWith('https://'))continue;
    const card=el('article',null,'library box paper');
    card.append(el('div',r.region+' · '+r.year,'eyebrow'),el('h3',r.name),el('p',r.summary));
    if(Number.isFinite(r.before)&&Number.isFinite(r.after)){
      const panel=el('div');
      const metrics=[[r.metric,r.unit,r.before,r.after]];
      if(r.addressCounts?.length===2&&r.addressCounts.every(Number.isSafeInteger)){
        metrics.push(['Distinct IP addresses per week','addresses',...r.addressCounts]);
      }
      function draw(i){
        const [title,unit,before,after]=metrics[i];
        const delta=(after-before)/before*100;
        panel.replaceChildren(el('h4',title+' · '+(delta>0?'+':'')+delta.toFixed(1)+'%'));
        for(const [label,v] of [['Before',before],['After',after]]){
          const line=el('div',null,'flex');
          line.append(el('span',label),el('b',n(v)+' '+unit));
          panel.append(line,track(v,Math.max(before,after)));
        }
      }
      if(metrics.length>1){
        const label=el('label','Compare weekly figures ','inline');
        const select=el('select');
        select.add(new Option('Requests','0'));
        select.add(new Option('Distinct addresses','1'));
        select.onchange=()=>draw(Number(select.value));
        panel.setAttribute('aria-live','polite');
        label.append(select);card.append(label);
      }
      card.append(panel);
      draw(0);
    }
    if(r.note)card.append(el('p',r.note,'quiet small'));
    card.append(link(r.url,'Read the source ↗'));
    list.append(card);
  }
}
function imported(input,label){
  try{
    const minimum=$('minimum').valueAsNumber;
    const list=localBursts.detect(input,minimum);
    if(!list.length){text('lab-msg','No five-minute window reached '+n(minimum)+' views. The previous report is unchanged.');return;}
    setHash('#archive');
    useData(list,label+' · '+n(list.length)+(list.length===1?' burst':' bursts')+' · Minimum '+n(minimum)+' in 5 min');
    text('lab-msg','Local cases are shown in the replay above.');
    $('archive').scrollIntoView();
  }catch(error){text('lab-msg',error.message+' The previous report is unchanged.');}
}
$('demo').onclick=()=>imported($('example').textContent,'Fictional example');
$('load').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;e.target.value='';
  if(file.size>2000000){text('lab-msg','Choose a CSV of at most 2 MB.');return;}
  try{imported(await file.text(),'Local CSV');}
  catch{text('lab-msg','Unable to read this file. The previous report is unchanged.');}
};
$('go-back').onclick=$('reset').onclick=()=>{
  if(!archive){location.reload();return;}
  setHash('#archive');useData(archive.cases);text('lab-msg','Public archive restored.');
  $('archive').scrollIntoView();
};
async function read(url){
  const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});
  if(!res.ok)throw Error('Missing archive');
  return res.json();
}
async function start(){
  try{
    const data=await read('./data/archive.json');
    if(data.version!==1||!['cases','coverage','bots','health'].every(k=>Array.isArray(data[k]))||
        !data.cases.every(r=>/^[a-z0-9-]+$/.test(r.id)&&/^[a-z0-9-]+$/.test(r.tool)&&
        Object.hasOwn(labels,r.kind)&&r.views>=r.peak&&r.bins?.[0]===r.peak&&r.peak>=100))throw Error('Invalid archive');
    archive=data;showArchive();
    try{updateLens=window.trafficLens(data);}catch{$('traffic-lens').hidden=true;}
    if(!local)useData(archive.cases,'',location.hash.startsWith('#case=')?location.hash.slice(6):studies.find(s=>location.hash===idLink(s))?.id);
    else show('go-back',true);
  }catch{
    if(!local){show('archive-ready',false);show('load-error',true);text('archive-status','No archive reading.');}
  }
  demoCrawl();
  let http,source;
  try{source=await read('./data/requests.json');http=robotWatchRequests.read(source);requestActivity(http);}
  catch{compareDays(null);text('request-status','The HTTP archive is unavailable. Browser reports and burst replays load separately.');}
  for(const [id,panel] of [['allowance',window.robotWatchAllowance],['activity-clock',window.robotWatchClock],['campaigns',window.robotWatchCampaigns]]){
    try{
      if(!http)throw Error('No HTTP reports');
      panel.mount(source);
    }catch{
      text(id,'This chart could not load. Try the archived data under Sources.');
    }
  }
  if($('sg-chart')){
    try{window.robotWatchSingapore.mount(source);}
    catch{text('sg-chart','The hourly chart could not load. Check the saved figures below.');}
  }
  try{window.probeWatch.mount(http);}
  catch{text('pw-loading','Unable to read the request patterns.');show('pw-loading',true);show('pw-live',false);}
  if(http&&updateLens)updateLens(http);
  const index=robotWatchGuide.index(http);
  transfers(index);showGuide(index);
  try{library(await read('./libraries.json'));}
  catch{$('library-list').prepend(el('p','The library studies could not be loaded.'));}
  if(!local){
    if(location.hash.startsWith('#case='))$('archive').scrollIntoView();
    else if(location.hash){
      const id=location.hash.slice(1);
      if(['sources','probe-method','agent-method','crawl-method','distributed-method','http-method','coolcode-checks'].includes(id))$(id).open=true;
      if(['bot-impersonation','wildcards','singapore','cybercrime','activity-clock','allowance','campaigns','named-traffic','probe-watch','probe-method','ledger','tactics','experiments','behaviour','patterns','trends','field-log','profiles','crawl-method','distributed-method','http-method','libraries','sources','agent-method','method','lab','archive',...studies.map(study=>study.id),'coolcode-checks','crawlers','downloads','check-study','field-guide','requests','crawler-runs','quiz'].includes(id))$(id)?.scrollIntoView();
    }
  }
}
start();
})();

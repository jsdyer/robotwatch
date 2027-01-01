/* The date and chart selections never leave the page. Counts come from the same release as the HTTP archive. */
(function(){
  'use strict';
  const dayMs=86400000,fmt=new Intl.NumberFormat('en-CA');
  const dayText=day=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(day));
  const hour=h=>String(h).padStart(2,'0')+':00';
  const shown=n=>Number.isSafeInteger(n)&&n>=10;
  const safe=n=>n===0||shown(n);
  const acceptable=(t,s)=>(t===null||shown(t))&&(s===null||shown(s)&&shown(t)&&safe(t-s));
  function series(source){
    const data=new Map();
    for(const {day,workerStudy:p} of source.days){
      if(p===undefined)continue;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||new Date(day).toISOString().slice(0,10)!==day||data.has(day)||
        p.version!==1||![p.hours,p.singapore].every(a=>Array.isArray(a)&&a.length===24)||
        !p.hours.every((n,i)=>acceptable(n,p.singapore[i]))||!p.hours.some(shown))throw Error('Invalid hourly series');
      data.set(day,p);
    }
    return data;
  }
  function compare(data,day){
    const study=data.get(day);
    if(!study)throw Error('Missing day');
    const prior=Array.from({length:7},(_,i)=>data.get(new Date(Date.parse(day)-(i+1)*dayMs).toISOString().slice(0,10))).filter(Boolean);
    const slots=study.hours.map((calls,i)=>{
      const singapore=study.singapore[i];
      const values=prior.map(p=>p.singapore[i]).filter(shown).sort((a,b)=>a-b);
      const count=values.length;
      // One or two dates are too few for a useful reference line.
      const median=count<3?null:(values[Math.floor((count-1)/2)]+values[Math.floor(count/2)])/2;
      return {calls,singapore,count,median};
    });
    const matched=slots.filter(s=>shown(s.singapore));
    const total=matched.reduce((sum,s)=>sum+s.calls,0);
    const sin=matched.reduce((sum,s)=>sum+s.singapore,0);
    const share=total?100*sin/total:null;
    const peak=matched.length?Math.max(...matched.map(s=>s.singapore)):null;
    const focus=peak===null?slots.findIndex(s=>shown(s.calls)):slots.findIndex(s=>s.singapore===peak);
    const max=Math.max(...slots.map(s=>Math.max(s.calls||0,s.median||0)));
    return {slots,matched:matched.length,total,sin,share,focus,max};
  }
  function describe(s,i){
    const lead=hour(i)+' UTC · ';
    if(s.calls===null)return lead+'No published worldwide figure.';
    if(s.singapore===null)return lead+fmt.format(s.calls)+' calls worldwide. The Singapore count was withheld or missing.';
    return lead+fmt.format(s.singapore)+' of '+fmt.format(s.calls)+' calls ran in Singapore ('+(100*s.singapore/s.calls).toFixed(1)+'%).';
  }
  function el(tag,txt='',cls=''){
    const node=document.createElement(tag);
    node.textContent=txt;
    if(cls)node.className=cls;
    return node;
  }
  function mount(source){
    const root=document.getElementById('sg-chart'), data=series(source);
    if(!data.size)throw Error('No released series');
    const days=[...data.keys()].sort().reverse();
    const frame=el('div','','sg-frame'),picker=el('select'),label=el('label','UTC day'),top=el('div','','sg-top');
    for(const day of days)picker.add(new Option(dayText(day),day));
    picker.value=data.has('2027-01-01')?'2027-01-01':days[0];
    label.append(picker);
    const score=el('strong'),explain=el('span'),headline=el('div'),coverage=el('p','','sg-coverage');
    headline.append(score,explain);
    top.append(headline,label);
    const plot=el('div','','sg-plot'),legend=el('div','','sg-key');
    legend.append(el('span','Worldwide','sg-world'),el('span','Singapore','sg-sin'),el('span','Earlier median in Singapore','sg-ref'));
    plot.setAttribute('role','group');
    plot.setAttribute('aria-label','Calls per hour, UTC. Use left and right arrows to choose an hour.');
    const labels=el('div','','sg-hours');
    labels.setAttribute('aria-hidden','true');
    for(let i=0;i<24;i+=4)labels.append(el('span',hour(i).slice(0,2)));
    const readout=el('div','','sg-readout'),detail=el('strong'),prior=el('p'),axis=el('p','','sg-axis');
    readout.setAttribute('role','status');readout.setAttribute('aria-atomic','true');
    readout.append(detail,prior);
    const controls=el('div','','sg-move'),previous=el('button','← Earlier'),next=el('button','Later →'),chosen=el('b');
    previous.type=next.type='button';
    previous.setAttribute('aria-label','Previous hour');
    next.setAttribute('aria-label','Next hour');
    controls.append(previous,chosen,next);
    frame.append(top,coverage,legend,axis,plot,labels,controls,readout);
    const note=el('p','Select an hour or use the arrow keys. The gold mark shows the median Singapore count at that hour over the preceding seven UTC dates, where at least three dates have figures. Stripes mark hours without a Singapore count. A dot means neither count was published.','quiet');
    root.replaceChildren(frame,note);
    function draw(){
      const {slots,matched,total,sin,share,focus,max}=compare(data,picker.value);
      score.textContent=share===null?'—':share.toFixed(1)+'%';
      explain.textContent=matched===24?'of calls ran in Singapore':matched?'Singapore share in matched hours':'Singapore share unknown';
      coverage.textContent=matched?fmt.format(sin)+' of '+fmt.format(total)+' calls across '+matched+' of 24 hours with both counts.':'No hours have both counts. We can only show the worldwide figures.';
      axis.textContent='Calls per hour · 0 to '+fmt.format(max)+' · UTC';
      plot.replaceChildren();
      let active;
      const select=i=>{
        active=i;
        chosen.textContent=hour(i)+' UTC';
        previous.disabled=i===0;next.disabled=i===23;
        const s=slots[i];
        detail.textContent=describe(s,i);
        prior.textContent=s.median===null?
          'No median for this hour. '+s.count+' of the previous 7 dates have Singapore counts.':
          'Earlier median in Singapore · '+fmt.format(s.median)+' calls across '+s.count+' of the previous 7 dates.';
        Array.from(plot.children).forEach((b,j)=>{
          b.setAttribute('aria-pressed',String(i===j));
          b.tabIndex=i===j?0:-1;
        });
      };
      for(const [i,s] of slots.entries()){
        const b=el('button');
        b.type='button';b.setAttribute('aria-label',describe(s,i));
        const bar=(n,cls)=>{
          const line=el('i','',cls);
          line.style.setProperty('--sg-ratio',100*n/max+'%');
          b.append(line);
        };
        if(s.calls===null)b.append(el('i','·','sg-gap'));
        else bar(s.calls,s.singapore===null?'sg-all sg-hidden-part':'sg-all');
        if(s.singapore!==null)bar(s.singapore,'sg-part');
        if(s.median!==null)bar(s.median,'sg-marker');
        b.onclick=()=>select(i);
        b.onkeydown=e=>{
          const next={ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(23,i+1),Home:0,End:23}[e.key];
          if(!Number.isInteger(next))return;
          e.preventDefault();select(next);plot.children[next].focus();
        };
        plot.append(b);
      }
      previous.onclick=()=>select(Math.max(0,active-1));
      next.onclick=()=>select(Math.min(23,active+1));
      select(focus);
    }
    picker.onchange=draw;draw();
  }
  const api={mount,series,compare,describe};
  if(typeof module!=='undefined')module.exports=api;
  else window.robotWatchSingapore=api;
})();

/* Released HTTP aggregates only. Keep unavailable dates and withheld cells
   distinct from zero. Compare hours over the same set of complete dates. */
(()=>{
  'use strict';
  const DAY=86400000;
  const hours=Array.from({length:24},(_,i)=>i);
  const valid=n=>Number.isSafeInteger(n)&&(n===0||n>=10);
  const iso=t=>new Date(t).toISOString().slice(0,10);
  const dayOK=d=>typeof d==='string'&&Number.isFinite(Date.parse(d))&&iso(Date.parse(d))===d;
  const hour=h=>String(h).padStart(2,'0');
  const period=h=>hour(h)+':00–'+hour(h+1)+':00';
  const fmt=n=>n.toLocaleString('en-CA');
  const short=d=>new Date(d+'T00:00Z').toLocaleDateString('en-GB',
    {timeZone:'UTC',day:'numeric',month:'short'});
  const date=d=>short(d)+' '+d.slice(0,4);
  const span=rows=>rows.length===1?date(rows[0].day):date(rows[0].day)+' – '+date(rows.at(-1).day);

  // Fail closed for invalid dimensions or counts. Never use a different
  // day's totals to fill a cell or infer a withheld value by subtraction.
  function series(packet,mode,omit){
    const g=packet?.timeGrid;
    if(packet?.partial||g?.version!==1||typeof g.sampled!=='boolean'||
       !['requests','named'].includes(mode))return null;
    const counts=g[mode];
    if(!Array.isArray(counts)||counts.length!==24||
       (omit&&(!Array.isArray(g.checks)||g.checks.length!==24)))return null;
    const out=[];
    for(const h of hours){
      const n=counts[h],own=omit?g.checks[h]:0;
      if((n!==null&&!valid(n))||(own!==null&&!valid(own)))return null;
      if(n===null||own===null){out.push(null);continue;}
      if(!valid(n-own))return null;
      out.push(n-own);
    }
    return out;
  }

  function observed(rows,h){
    const visible=rows.filter(r=>Number.isSafeInteger(r.cells?.[h]));
    const sum=visible.reduce((s,r)=>s+r.cells[h],0);
    if(!visible.length||!Number.isSafeInteger(sum))return null;
    return {n:visible.length,sum,mean:sum/visible.length,sampled:visible.some(r=>r.sampled)};
  }

  function profile(rows){
    if(!rows.length)return null;
    const sums=hours.map(h=>rows.reduce((n,r)=>n+r.cells[h],0));
    const total=sums.reduce((a,b)=>a+b,0);
    if(!Number.isSafeInteger(total))return null;
    const max=Math.max(...sums),min=Math.min(...sums);
    return {sums,total,max,min,busy:hours.filter(h=>sums[h]===max),
      quiet:hours.filter(h=>sums[h]===min),sampled:rows.some(r=>r.sampled)};
  }

  function report(days,end,limit=7,mode='requests',omit=false){
    const records=new Map();
    for(const row of days)if(dayOK(row?.day))records.set(row.day,row);
    if(!records.size||!dayOK(end)||!Number.isInteger(limit)||limit<1||limit>31)return null;
    const stop=Date.parse(end),start=Math.max(stop-(limit-1)*DAY,Date.parse([...records.keys()].sort()[0]));
    const rows=[];
    for(let t=start;t<=stop;t+=DAY){
      const day=iso(t),packet=records.get(day);
      const cells=series(packet,mode,omit);
      rows.push({day,cells,sampled:!!cells&&packet.timeGrid.sampled,
        complete:!!cells&&!cells.includes(null),
        reason:cells?'':packet?.partial?'Partial date':omit&&packet?.timeGrid?.checks===null?
          'Hourly site checks unavailable':'No hourly coverage'});
    }
    if(!rows.length)return null;
    const full=rows.filter(r=>r.complete);
    const size=Math.floor(full.length/2);
    const earlier=full.slice(0,size),later=full.slice(-size);
    const change=size>=2?{earlier,later,first:profile(earlier),last:profile(later)}:null;
    const peak=rows.reduce((max,row)=>row.cells?Math.max(max,...row.cells):max,0);
    return {rows,full,peak,summary:profile(full),sampled:rows.some(r=>r.sampled),
      change,hasChecks:rows.some(r=>series(records.get(r.day),mode,true)!==null)};
  }
  if(typeof module!=='undefined')module.exports={report,series,profile,observed};
  if(typeof window==='undefined')return;
  window.robotWatchClock={mount};

  function el(tag,text,cls){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className='ac-'+cls;
    if(tag==='button')node.type='button';
    return node;
  }
  const peakText=p=>p.max===p.min?'All hours tied':hour(p.busy[0])+':00'+
    (p.busy.length>1?' (tie)':'');
  function mount(raw){
    const root=document.getElementById('activity-clock');
    if(!root)return;
    const days=Array.isArray(raw?.days)?raw.days.filter(r=>dayOK(r?.day)):[];
    const dates=[...new Set(days.map(r=>r.day))].sort().reverse();
    const title=el('h2','When is CoolCode busiest?');
    root.replaceChildren(el('p','Sitewide HTTP activity · UTC','eyebrow'),title);
    if(!dates.length||!days.some(d=>series(d,'requests',false))){
      root.append(el('p','No complete HTTP dates have been released for this chart yet.'));
      return;
    }
    const filter=el('div',null,'filters');
    const createSelect=(name,id,items)=>{
      const label=el('label',name),select=el('select');
      select.id='ac-'+id;
      for(const [value,label] of items)select.add(new Option(label,value));
      label.append(select);filter.append(label);return select;
    };
    const mode=createSelect('Count','mode',[['requests','All HTTP requests'],['named','Named automation']]);
    const limit=createSelect('Show','limit',[[7,'Up to 7 days'],[14,'Up to 14 days'],[28,'Up to 28 days']]);
    const end=createSelect('Through','end',dates.map(d=>[d,date(d)]));
    const label=el('label',null,'omit'),omit=el('input');
    omit.type='checkbox';omit.id='ac-omit';
    label.append(omit,'Exclude CoolCode checks');filter.append(label);
    const context=el('p',null,'scope');
    const panel=el('div',null,'panel');
    const takeaway=el('div',null,'headline'),range=el('p',null,'range');
    const graph=el('div',null,'graph'),legend=el('div',null,'legend');
    const selection=el('output',null,'selection'),comparison=el('div',null,'comparison');
    selection.id='ac-selection';selection.setAttribute('aria-live','polite');
    const key=el('span',null,'key');
    key.append('Fewer');
    for(let level=1;level<=5;level++){
      const swatch=el('i');swatch.dataset.ac=level;key.append(swatch);
    }
    key.append('More');
    legend.append(key);
    for(const [type,text] of [['zero','Zero'],['held','Withheld'],['gap','No data']]){
      const swatch=el('i');swatch.dataset.ac=type;
      const entry=el('span',null,'key');entry.append(swatch,text);legend.append(entry);
    }
    const help=el('p','Choose a bar or square to read the count. Use the arrow keys to move through the chart.','help');
    panel.append(takeaway,range,graph,legend,selection,help);
    const note=el('details',null,'notes');
    const csv=el('a','Hourly CSV'),json=el('a','Cloudflare archive');
    csv.href='./data/activity-clock.csv';csv.download='';
    json.href='./data/requests.json';
    note.append(el('summary','How to read this chart'),
      el('p','A square counts the requests recorded during one UTC hour. A browser may fetch many files for a single page. Named automation includes requests that identified themselves as crawlers or other automated programs. A name can be imitated.'),
      el('p','The bars add the same hour across dates with all 24 counts available for the selected filter. Their heights use a linear scale. The squares use a square-root colour scale so that quieter times are still visible next to a spike. The scale adjusts to the selected period. A recorded zero can miss traffic when Cloudflare samples requests.'),
      el('p','The comparison uses equal numbers of complete dates at each end. If there is an odd number, it skips the middle date. A change in peaks may reflect a single large event or different weekdays. UTC stays fixed throughout the year.'),
      json,' · ',csv);
    const frame=el('div',null,'frame');
    frame.append(filter,context,panel,comparison,note);root.append(frame);
    let model,selected,buttons;
    function read(i,h,focus=false){
      const {summary,full,rows}=model;
      const row=rows[i],cell=row?.cells?.[h];
      const id=i+':'+h;
      const previous=buttons.get(selected);
      if(previous){
        delete previous.parentElement.dataset.tip;
        previous.tabIndex=-1;previous.setAttribute('aria-pressed','false');
      }
      selected=id;
      const current=buttons.get(id);
      current.tabIndex=0;current.setAttribute('aria-pressed','true');
      if(focus)current.focus();
      // Long calendars can push the readout below the phone viewport.
      // Also show a short label beside a focused cell when this happens.
      const rect=selection.getBoundingClientRect();
      if(current===document.activeElement&&(rect.top<0||rect.bottom>window.innerHeight)){
        current.parentElement.dataset.tip=current.title;
      }
      const text=el('b',period(h)+' UTC');
      selection.replaceChildren(text);
      if(row){
        const value=cell===undefined?row.reason:cell===null?'Count withheld':
          (row.sampled?'≈ ':'')+fmt(cell)+' requests';
        selection.append(el('span',date(row.day)+' · '+value));
        if(cell==null)return;
        const seen=observed(rows,h);
        if(seen?.n>1&&seen.sum>0){
          const pct=(cell*100/seen.sum).toFixed(1);
          selection.append(el('span',pct+'% of the '+fmt(seen.sum)+' requests across the '+seen.n+
            ' dates with a published count for this hour.'));
        }
        return;
      }
      const obs=observed(rows,h);
      if(summary){
        selection.append(el('span',(summary.sampled?'≈ ':'')+fmt(summary.sums[h])+' across '+full.length+
          ' complete '+(full.length===1?'day':'days')));
      }
      if(obs&&obs.n>1){
        const mean=obs.mean>0&&obs.mean<1?'<1':fmt(Math.round(obs.mean));
        selection.append(el('span',obs.n===full.length?mean+' per day on average':
          'Including dates with gaps elsewhere, '+(obs.sampled?'≈ ':'')+fmt(obs.sum)+' over '+obs.n+
            ' dates with this hour published ('+mean+' per day).'));
      }
    }
    function button(i,h,name,type){
      const b=el('button',null,type);
      b.title=name;b.setAttribute('aria-label',name);b.tabIndex=-1;
      b.setAttribute('aria-pressed','false');
      b.onclick=()=>read(i,h,true);
      b.onkeydown=e=>{
        const shifts={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]};
        if(!Object.hasOwn(shifts,e.key))return;
        e.preventDefault();
        const [dy,dx]=shifts[e.key],x=h+dx,y=i+dy;
        if(buttons.has(y+':'+x))read(y,x,true);
      };
      buttons.set(i+':'+h,b);return b;
    }
    function render(){
      const args=[days,end.value,+limit.value,mode.value];
      model=report(...args,omit.checked);
      if(!model.hasChecks&&omit.checked){omit.checked=false;model=report(...args,false);}
      omit.disabled=!model.hasChecks;label.hidden=omit.disabled;
      const {rows,full,summary,peak,sampled,change}=model;
      context.textContent=(mode.value==='named'?'Requests carrying an automation label. ':'All requests to the main and www sites. ')+
        (omit.checked?'Dates without hourly check counts are excluded.':
          'Includes CoolCode’s own checks.'+(!model.hasChecks?' Separate hourly check counts are unavailable here.':''));
      const active=mode.value==='named'?'Named automation':'All HTTP requests';
      const scope=active+(omit.checked?' without CoolCode checks':'')+' · '+span(rows)+' UTC'+
        (sampled?' · Sampled estimates':'');
      takeaway.replaceChildren();
      if(summary&&summary.max!==summary.min){
        for(const [name,where,count] of [['Busiest',summary.busy,summary.max],['Quietest',summary.quiet,summary.min]]){
          const item=el('div');
          item.append(el('small',name+' hour'+(where.length>1?' (tie)':'')),el('b',period(where[0])),
            el('span',(summary.sampled?'≈ ':'')+fmt(count)+' requests'));
          takeaway.append(item);
        }
      }else if(summary){
        takeaway.append(el('b',fmt(summary.max)+' requests in each hourly total'));
      }
      const coverage=rows.length===1?(full.length?'All 24 counts available':'Fewer than 24 counts available'):
        full.length+' of '+rows.length+' dates have all 24 counts';
      range.textContent=scope+'. '+coverage+'. '+(summary?'Bars sum each hour across those dates.':'No complete dates for the hourly totals.');
      buttons=new Map();
      graph.replaceChildren();
      // Two groups of 12 become stacked half-days on small screens. Each
      // uses the same count scale, and the controls keep their exact times.
      for(const start of [0,12]){
        const half=el('div',null,'half'),head=el('div',null,'hours');
        head.append(el('span','UTC','rowname'));
        const slice=hours.slice(start,start+12);
        for(const h of slice)head.append(el('span',hour(h)));
        half.append(head);
        if(summary){
          const bars=el('div',null,'bars');bars.append(el('span','Sum','rowname'));
          for(const h of slice){
            const count=summary.sums[h];
            const bar=button(-1,h,period(h)+' UTC · '+(summary.sampled?'≈ ':'')+fmt(count)+' across complete dates','bar');
            const fill=el('i');
            if(count){
              fill.style.height=100*count/summary.max+'%';
              if(summary.max>summary.min&&count===summary.max)fill.className='ac-high';
            }
            bar.append(fill);bars.append(bar);
          }
          half.append(bars);
        }
        rows.forEach((row,i)=>{
          const line=el('div',null,'cells');line.append(el('span',short(row.day),'rowname'));
          for(const h of slice){
            const count=row.cells?.[h];
            const description=count===undefined?row.reason:count===null?'Count withheld':(row.sampled?'≈ ':'')+fmt(count)+' requests';
            const b=button(i,h,date(row.day)+' · '+period(h)+' UTC · '+description,'cell');
            b.dataset.ac=count===undefined?'gap':count===null?'held':count===0?'zero':Math.ceil(5*Math.sqrt(count/peak));
            line.append(b);
          }
          half.append(line);
        });
        graph.append(half);
      }
      const startRow=rows.findIndex(r=>r.cells?.some(v=>v===peak));
      read(summary?-1:Math.max(0,startRow),summary?.busy[0]??rows[startRow]?.cells.indexOf(peak)??0);
      comparison.replaceChildren();
      if(change?.first&&change?.last){
        const {earlier,later,first,last}=change;
        comparison.append(el('h3','Did the busiest hour move?'));
        for(const [set,p] of [[earlier,first],[later,last]]){
          const card=el('div');
          card.append(el('span',span(set)),el('b',peakText(p)),
            el('span',(p.sampled?'≈ ':'')+fmt(p.max)+' across '+set.length+' complete days'));
          comparison.append(card);
        }
        comparison.append(el('p','Start times in UTC. '+(full.length%2?'The middle date is left out. ':'')+
          'One large burst can shift the peak.'));
      }else comparison.append(el('p','Comparing earlier and later peaks needs at least four complete dates.'));
    }
    for(const input of [mode,end,limit,omit])input.onchange=render;
    render();
  }
})();

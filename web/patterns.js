// Each point represents one declared name on one UTC date. Never divide a
// published subtotal by a multi-day total with a different reporting window.
const robotWatchPatterns=(()=>{
  const ms=86400000;
  const number=n=>n.toLocaleString('en-CA');
  const short=day=>new Date(day).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  const date=day=>short(day)+' '+day.slice(0,4);
  const percent=n=>n===0?'0%':n<.1?'<0.1%':n<100&&n>99.9?'>99.9%':n.toFixed(1)+'%';
  const metrics={missing:'404 share',large:'Watched file share',requests:'Requests'};
  const caption={missing:'returned 404',large:'were for watched files'};
  const windowSize=14;

  function timeline(view,family,metric){
    const days=new Map(view.daily.map(d=>[d.day,d]));
    const rows=new Map(view.rows.filter(r=>r.family===family).map(r=>[r.day,r]));
    const points=[],tools=new Map();
    let previous,change=null,run=0,longest=0,runEnd;
    for(let t=Date.parse(view.first);t<=Date.parse(view.last);t+=ms){
      const day=new Date(t).toISOString().slice(0,10),row=rows.get(day),release=days.get(day);
      const value=row?.[metric]??null;
      const amount=value===null?null:metric==='requests'?value:100*value/row.requests;
      const point={day,row,amount,partial:release?.partial,sampled:release?.sampled,
        reason:!release?'No day in the archive':!row?'No published count for this name':
          value===null?'Breakdown withheld or unavailable':null};
      points.push(point);
      run=row?run+1:0;
      if(run>longest){longest=run;runEnd=day;}
      for(const tool of row?.tools||[]){
        const item=tools.get(tool.tool)||{name:tool.name,days:0};
        item.days++;
        tools.set(tool.tool,item);
      }
      if(previous?.amount!=null&&amount!==null&&!point.partial&&!previous.partial){
        const delta=amount-previous.amount;
        if(delta&&(!change||Math.abs(change.delta)<Math.abs(delta)))change={from:previous,to:point,delta};
      }
      previous=point;
    }
    const repeated=[...tools.values()].filter(t=>t.days>1)
      .sort((a,b)=>b.days-a.days||a.name.localeCompare(b.name))[0];
    return {points,change,longest,runEnd,repeated,appearances:rows.size};
  }
  const valueLabel=(p,metric)=>p.reason||(metric==='requests'?number(p.amount):percent(p.amount));
  function reading(p,metric){
    const detail=p.reason||(metric==='requests'?number(p.amount)+' requests':
      valueLabel(p,metric)+' · '+number(p.row[metric])+' of '+number(p.row.requests)+' requests '+caption[metric]);
    return [date(p.day)+' UTC',detail,p.partial?'Partial day':'',p.sampled?'Sampled estimate':''].filter(Boolean).join(' · ');
  }
  function findings(family,series,metric){
    const {change,longest,runEnd,repeated,appearances,points}=series;
    const notes=[family+' appeared on '+number(appearances)+' of '+number(points.length)+' selected dates.'+
      (longest>1?' Its longest run lasted '+number(longest)+' days through '+date(runEnd)+'.':'')];
    if(change){
      const {from,to,delta}=change;
      const magnitude=Math.abs(delta);
      const step=metric==='requests'?number(magnitude)+' requests':
        (magnitude<.1?'<0.1':magnitude.toFixed(1))+' percentage points';
      notes.push('Largest change in '+metrics[metric].toLowerCase()+' between consecutive full days'+(from.sampled||to.sampled?' (estimated)':'')+
        ' · '+(delta>0?'up ':'down ')+step+' from '+valueLabel(from,metric)+' on '+date(from.day)+
        ' to '+valueLabel(to,metric)+' on '+date(to.day)+'.');
    }
    if(repeated)notes.push('Most often on this name’s published tool list · '+repeated.name+' on '+number(repeated.days)+' dates.');
    return notes;
  }
  function add(parent,tag,text,cls){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    parent.append(node);
    return node;
  }

  function singleDay(root,who,view,inspect){
    const chart=add(root,'div','','pattern-single');
    chart.setAttribute('role','status');
    const jump=add(root,'button','Filter to this name','pattern-inspect');
    jump.hidden=!inspect||view.families.length===1;
    jump.onclick=()=>inspect(who.value,view.first);
    add(root,'p','Shares can overlap. A request for a watched file may also return a 404.','pattern-note');
    function draw(){
      chart.replaceChildren();
      const row=view.rows.find(r=>r.family===who.value);
      add(chart,'b',who.value+' · '+reading({row,day:row.day,amount:row.requests,partial:row.partial,sampled:row.sampled},'requests'));
      for(const key of ['missing','large']){
        const amount=row[key]===null?null:100*row[key]/row.requests;
        const cell=add(chart,'div');
        const value=amount===null?'— breakdown withheld or unavailable':percent(amount)+' · '+number(row[key])+' requests';
        add(cell,'p',metrics[key]+' · '+value);
        const bar=add(cell,'div','','pattern-meter');
        if(amount)add(bar,'span').style.width=amount+'%';
      }
    }
    who.onchange=draw;
    draw();
  }
  function renderPatterns(root,view,inspect){
    const prior=root.querySelector('.pattern-name')?.value,priorMetric=root.querySelector('.pattern-metric')?.value;
    root.replaceChildren();
    root.hidden=!view.rows.length;
    if(root.hidden)return;
    const head=add(root,'div','','pattern-head');
    add(head,'h3',view.first===view.last?'Where did the requests go?':'How did one crawler’s habits change?');
    const select=(label,cls,items)=>{
      const box=add(head,'label',label);
      const input=add(box,'select','',cls);
      for(const [value,title] of items)input.add(new Option(title,value));
      return input;
    };
    const families=[...view.families].sort((a,b)=>b.days-a.days||b.requests-a.requests);
    const who=select('Name on this graph','pattern-name',families.map(f=>[f.id,f.name]));
    if(families.some(f=>f.id===prior))who.value=prior;
    if(view.first===view.last)return singleDay(root,who,view,inspect);
    const what=select('Daily measure','pattern-metric',Object.entries(metrics));
    const body=add(root,'div','','pattern-body');
    const figure=add(body,'figure');
    const line=add(figure,'figcaption','','pattern-range');
    const plot=add(figure,'div','','pattern-plot');
    const scale=add(plot,'div','','pattern-scale');
    const bars=add(plot,'div','','pattern-bars');
    bars.setAttribute('role','group');
    const dates=add(figure,'div','','pattern-dates');
    const read=add(figure,'p','','pattern-reading');
    read.setAttribute('role','status');
    const jump=add(figure,'button','Filter to this name and day','pattern-inspect');
    const aside=add(body,'div','','pattern-findings');
    const tip=add(root,'p','','pattern-note');
    let series,selected;
    function choose(index){
      selected=index;
      const point=series.points[index];
      read.textContent=reading(point,what.value);
      jump.hidden=!inspect||!point.row;
      jump.onclick=()=>inspect(who.value,point.day);
      for(const b of bars.children){
        const active=Number(b.dataset.index)===index;
        b.setAttribute('aria-pressed',String(active));
        b.tabIndex=active?0:-1;
      }
    }
    function draw(index){
      const {points}=series,metric=what.value;
      const last=points.length-1;
      const end=last-Math.floor((last-index)/windowSize)*windowSize;
      const start=Math.max(0,end-windowSize+1);
      const shown=points.slice(start,end+1);
      const label=who.value+' · '+metrics[metric]+' by UTC day';
      line.replaceChildren();bars.replaceChildren();dates.replaceChildren();scale.replaceChildren();
      add(line,'b',label);
      bars.setAttribute('aria-label',label);
      if(points.length>windowSize){
        const windows=add(line,'select');
        windows.setAttribute('aria-label','Dates on the graph');
        for(let i=last;i>=0;i-=windowSize){
          const first=points[Math.max(0,i-windowSize+1)].day,lastDay=points[i].day;
          windows.add(new Option(date(first)+(first===lastDay?'':' – '+date(lastDay)),i));
        }
        windows.value=String(end);
        windows.onchange=()=>{
          draw(Number(windows.value));
          line.querySelector('select').focus();
        };
      }
      // The vertical scale stays fixed when paging between dates.
      const top=metric==='requests'?points.reduce((m,p)=>Math.max(m,p.amount||0),1):100;
      add(scale,'span',metric==='requests'?number(top):'100%');
      add(scale,'span','0');
      shown.forEach((p,i)=>{
        const idx=start+i;
        const button=add(bars,'button');
        button.dataset.index=idx;
        button.title=reading(p,metric);
        button.setAttribute('aria-label',button.title);
        if(p.amount===null)add(button,'span','—','pattern-none');
        else if(p.amount===0)add(button,'span','0','pattern-zero');
        else {
          const stem=add(button,'span','',p.partial?'pattern-stem partial':'pattern-stem');
          stem.style.height=(p.amount/top*100)+'%';
        }
        button.onclick=()=>choose(idx);
        button.onkeydown=e=>{
          const to=({ArrowLeft:idx-1,ArrowRight:idx+1,Home:0,End:points.length-1})[e.key];
          if(to===undefined)return;
          e.preventDefault();
          if(to<0||to>=points.length)return;
          if(to<start||to>end)draw(to);else choose(to);
          bars.querySelector('[tabindex="0"]').focus();
        };
      });
      add(dates,'span',date(shown[0].day));
      if(shown.length>1)add(dates,'span',date(shown.at(-1).day));
      choose(index);
      tip.textContent='Select a day or use the arrow keys. '+(metric==='requests'?'':'Shares use all requests under that name on the same day. ')+
        'A dash means no published reading.'+(shown.some(p=>p.partial)?' Striped bars mark partial days.':'')+
        (shown.some(p=>p.sampled)?' Some counts are estimates.':'');
    }
    function refresh(preferred,index){
      const rows=view.rows.filter(r=>r.family===who.value);
      what.value=preferred||Object.keys(metrics).find(k=>rows.some(r=>r[k]!=null));
      series=timeline(view,who.value,what.value);
      const {points}=series;
      aside.replaceChildren();
      add(aside,'h4',date(view.first)+(view.first!==view.last?' – '+date(view.last):'')+' UTC');
      for(const note of findings(who.value,series,what.value))add(aside,'p',note);
      const latest=points.findLastIndex(p=>p.amount!==null);
      draw(index??(latest<0?points.findLastIndex(p=>p.row):latest));
    }
    who.onchange=()=>refresh();
    what.onchange=()=>refresh(what.value,selected);
    refresh(priorMetric);
  }
  return {renderPatterns,timeline,findings,reading};
})();
if(typeof module!=='undefined')module.exports=robotWatchPatterns;

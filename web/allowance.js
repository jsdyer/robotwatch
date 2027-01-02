// The browser works only from released figures. Never try to reconstruct
// an unpublished family from a daily total or a difference between charts.
(()=>{
  'use strict';
  const own='CoolCode checks', GB=1e9;
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  const total=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
  const n=x=>x.toLocaleString('en-CA');
  const cash=x=>'C$'+x.toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});
  const decimal=x=>x.toLocaleString('en-CA',{maximumFractionDigits:2});
  const data=b=>b>=1e7?decimal(b/GB)+' GB':b>=1e4?decimal(b/1e6)+' MB':n(b)+' B';
  const percent=p=>p>0&&p<0.05?'<0.1%':p.toFixed(1)+'%';
  const metrics=[['reads','Rows read','5 million rows'],['writes','Rows written','100,000 rows'],['calls','Worker requests','100,000']];
  const database=day=>day<'2027-01-03'?'Reporting':'Emergency';
  function cost(bytes,free,rate){
    if(!count(bytes)||![free,rate].every(x=>Number.isFinite(x)&&x>=0))return null;
    const excess=Math.max(0,bytes/GB-free);
    const extra=excess*rate, share=free>0?bytes/GB/free*100:null;
    if(extra>Number.MAX_SAFE_INTEGER/100||free>Number.MAX_SAFE_INTEGER||share>Number.MAX_SAFE_INTEGER)return null;
    return {excess,extra,share};
  }
  function volume(rows){
    if(!rows.length||rows.some(r=>!count(r.bytes)||!count(r.requests)))return null;
    const requests=total(rows,'requests'),bytes=total(rows,'bytes');
    return count(requests)&&count(bytes)?{requests,bytes}:null;
  }
  function days(source){
    const records=[];
    for(const p of source.days){
      const g=p.timeGrid;
      if(p.partial!==false||g?.version!==1||g.sampled!==p.sampled||!count(g.total)||!count(g.bytes))continue;
      const published=p.bots.filter(b=>b.family!==own);
      const all={requests:g.total,bytes:g.bytes},external=volume(published);
      const checks=count(g.checkBytes)&&count(g.checkTotal)?{bytes:g.checkBytes,requests:g.checkTotal}:null;
      const both=volume([external,checks].filter(Boolean));
      if(both&&(both.requests>g.total||both.bytes>g.bytes))continue;
      const choices=new Map([['all',all],['external',external],['checks',checks]]);
      for(const b of published)choices.set('bot:'+b.family,volume([b]));
      records.push({day:p.day,sampled:p.sampled,choices});
    }
    return records.sort((a,b)=>b.day.localeCompare(a.day));
  }
  function summary(records,through,period,key){
    const start=period==='month'?through.slice(0,8)+'01':through;
    const wanted=period==='month'?Number(through.slice(8)):1;
    const dates=records.filter(d=>d.day>=start&&d.day<=through);
    const chosen=dates.filter(d=>d.choices.get(key));
    if(!chosen.length)return null;
    const combine=k=>chosen.every(d=>d.choices.get(k))?volume(chosen.map(d=>d.choices.get(k))):null;
    const all=combine('all'),value=combine(key),external=combine('external'),checks=combine('checks');
    if(!all||!value)return null;
    const rest=checks&&external?all.bytes-external.bytes-checks.bytes:null;
    return {all,value,external,checks,rest,days:chosen.length,wanted,sampled:chosen.some(d=>d.sampled)};
  }
  function usage(source){
    return source.days.flatMap(({day,allowance:a})=>{
      if(a?.version!==1)return [];
      const values=metrics.map(([k])=>count(a[k])?a[k]/10:null);
      const known=values.filter(v=>v!==null);
      return known.length?[{day,values,max:Math.max(...known)}]:[];
    }).sort((a,b)=>b.day.localeCompare(a.day));
  }
  // D1 changed jobs at the UTC boundary. The visitor Worker stayed the same.
  function peaks(rows){
    return metrics.flatMap(([key,label],i)=>{
      const highs=new Map();
      for(const {day,values} of rows){
        const value=values[i],name=key==='calls'?label:database(day)+' · '+label;
        if(value!==null&&value>(highs.get(name)?.value??-1))highs.set(name,{name,day,value});
      }
      return [...highs.values()];
    });
  }
  function mount(source){
    const $=id=>document.getElementById('aw-'+id);
    const put=(id,s)=>{$(id).textContent=s;};
    function add(el,tag,s,cls){
      const child=document.createElement(tag);
      if(cls)child.className=cls;
      child.textContent=s;
      el.append(child);
      return child;
    }
    function bar(el,p,ceiling=115){
      el.replaceChildren();
      if(p===null)return;
      // Draw the allowance and any excess on the same scale. Always leave
      // room on the right of the reference line, even under the limit.
      const max=Math.max(ceiling,p);
      el.style.setProperty('--reference',10000/max+'%');
      add(el,'i','','aw-fill').style.width=Math.min(p,100)/max*100+'%';
      add(el,'i','','aw-over').style.width=Math.max(0,p-100)/max*100+'%';
    }
    const records=days(source);
    $('transfer').hidden=!records.length;
    $('empty').hidden=!!records.length;
    if(!records.length)put('empty','There is no complete day with a checked transfer total in this release.');
    if(records.length){
      const date=$('date'),period=$('period'),traffic=$('traffic'),plan=$('plan');
      date.replaceChildren(...records.map(d=>new Option(d.day,d.day)));
      function refreshOptions(){
        const last=traffic.value;
        const start=period.value==='month'?date.value.slice(0,8)+'01':date.value;
        const choices=new Map();
        for(const d of records){
          if(d.day<start||d.day>date.value)continue;
          for(const [k,v] of d.choices)if(v)choices.set(k,(choices.get(k)||0)+v.bytes);
        }
        const labels=[['external','Published bot and script labels'],['all','All HTTP traffic'],['checks',own]];
        const bots=[...choices.keys()].filter(k=>k.startsWith('bot:')).sort((a,b)=>choices.get(b)-choices.get(a));
        traffic.replaceChildren(...labels.filter(([k])=>choices.has(k)).map(([k,name])=>new Option(name,k)));
        if(bots.length){
          const group=add(traffic,'optgroup','');
          group.label='One label · largest transfer first';
          for(const k of bots)group.append(new Option(k.slice(4),k));
        }
        if(choices.has(last))traffic.value=last;
        draw();
      }
      function draw(){
        const key=traffic.value,month=period.value==='month';
        const report=summary(records,date.value,period.value,key);
        if(!report)return;
        const {value,all,external,checks,rest,sampled,days,wanted}=report;
        put('window',(sampled?'Estimated':'Recorded')+' transfer · '+(month?'through ':'')+date.value+' UTC');
        put('volume',data(value.bytes));
        put('share',n(value.requests)+' requests'+(all.bytes?' · '+percent(100*value.bytes/all.bytes)+' of bytes served':''));
        const stack=$('stack'),list=$('breakdown');
        stack.replaceChildren();list.replaceChildren();
        const parts=rest===null?[[all.bytes,'All HTTP responses']]:
          [[external.bytes,'Published bot and script labels'],[checks.bytes,'CoolCode’s own checks'],[rest,'Other traffic, including unknowns']];
        for(const [i,[bytes,name]] of parts.entries()){
          const cls='aw-part'+i;
          if(all.bytes)add(stack,'i','',cls).style.width=100*bytes/all.bytes+'%';
          const item=add(list,'p','');
          add(item,'i','',cls);add(item,'span',name);add(item,'b',data(bytes));
        }
        stack.hidden=parts.length===1||!all.bytes;
        put('coverage',(month?n(days)+' of '+n(wanted)+' UTC days included. ':'Full UTC day. ')+
          (days<wanted?'Skipped dates lack a complete day or published figure. ':'')+
          (rest===null?'A full breakdown is unavailable. ':'')+'Bot labels can be imitated.');
        const custom=plan.value==='custom';
        $('custom').hidden=!custom;
        const free=custom?$('free').valueAsNumber:Number(plan.value);
        const rate=custom?$('rate').valueAsNumber:5;
        const quote=cost(value.bytes,free,rate);
        put('benchmark',custom?'Your comparison':'Internet-Canada · '+plan.selectedOptions[0].textContent);
        put('extra',quote?cash(quote.extra):'—');
        put('math',quote?(quote.excess?decimal(quote.excess)+' GB over × '+cash(rate)+' per GB. Calculated before rounding.':'The selected traffic fits within the allowance.'):'Use non-negative numbers for both fields.');
        put('summary',!quote?'Check the comparison figures.':quote.share===null?'No included bandwidth left.':percent(quote.share)+' of '+decimal(free)+' GB '+(custom?'remaining':'for the month')+'.');
        $('scale').hidden=quote?.share==null;
        bar($('scale'),quote?.share??null);
        // The headline example always compares one measured day with Bronze.
        const day=records.find(d=>d.day===date.value);
        const biggest=[...day.choices].filter(([k,v])=>v&&k.startsWith('bot:')).sort((a,b)=>b[1].bytes-a[1].bytes)[0];
        const fact=$('fact');fact.replaceChildren();
        if(biggest){
          const [k,v]=biggest;
          add(fact,'strong','Biggest transfer by a single bot or script label. ');
          fact.append('On '+date.value+' UTC, requests labelled '+k.slice(4)+' received '+data(v.bytes)+', '+percent(100*v.bytes/(5*GB))+' of the Bronze monthly allowance in one day. ');
          const btn=add(fact,'button','Price that day');
          btn.onclick=()=>{period.value='day';refreshOptions();traffic.value=k;draw();traffic.focus();};
        }
      }
      for(const el of [period,date])el.onchange=refreshOptions;
      for(const el of [plan,traffic])el.onchange=draw;
      for(const id of ['free','rate'])$(id).oninput=draw;
      refreshOptions();
    }
    const rows=usage(source);
    $('quotas').hidden=!rows.length;
    if(!rows.length)return;
    const when=$('when'),picks=$('picks');
    when.replaceChildren(...rows.map(r=>new Option(r.day,r.day)));
    function drawLimits(){
      const row=rows.find(r=>r.day===when.value),list=$('gauges');
      list.replaceChildren();
      add(list,'strong',database(row.day)+' database · '+row.day+' UTC');
      metrics.forEach(([,label,unit],i)=>{
        const p=row.values[i],item=add(list,'div','','aw-measure');
        add(item,'span',label+' · '+unit);
        const gauge=add(item,'div','','aw-scale');
        gauge.hidden=p===null;
        if(p!==null)bar(gauge,p,Math.max(115,row.max));
        add(item,'b',p===null?'No reading':percent(p),p>100?'aw-high':'');
      });
      for(const btn of picks.children)btn.setAttribute('aria-pressed',String(btn.dataset.day===when.value));
    }
    picks.replaceChildren();
    peaks(rows).forEach(best=>{
      const btn=add(picks,'button',best.name+' · '+percent(best.value)+' · '+best.day);
      btn.dataset.day=best.day;
      btn.onclick=()=>{when.value=best.day;drawLimits();};
    });
    when.onchange=drawLimits;
    when.value=rows.reduce((a,b)=>b.max>a.max?b:a).day;
    drawLimits();
  }
  const api={mount,days,summary,cost,usage,peaks};
  if(typeof module!=='undefined')module.exports=api;
  if(typeof window!=='undefined')window.robotWatchAllowance=api;
})();

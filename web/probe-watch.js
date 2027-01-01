/* The 404 study, path matches and host labels use independent measurements.
   Never assign an address, port, country, person or crawler to a match. */
(()=>{
  'use strict';
  const kinds={
    config:['Settings files','These names resemble files that tell a program how to run. An old app may also look for a settings file that moved.'],
    cms:['Site software','These addresses look like parts of a content management system. A program may try them on many sites, even ones built without that software.'],
    admin:['Sign-in pages','These addresses look like entrances to a control panel or login screen. Bookmarks and automated checks can both lead here.'],
    repository:['Code history','These names resemble the records a developer uses to track code changes. A request tells us nothing about the contents.'],
    backup:['Backups','The name suggests a saved copy of a file or database. The response says the address wasn’t found.'],
    hidden:['Other hidden files','A name started with a dot. Many computers hide these files from ordinary directory listings. Some dot files are public by design.']
  };
  const patterns={
    admin_panels:'Control panels',api_probe:'App interfaces',backup_files:'Backup names',
    boaform:'Router forms',camera_dvr:'Cameras and routers',cgi_bin:'Server scripts',env_files:'App settings',
    hnap:'Network devices',jndi_log4j:'Java lookup text',phpmyadmin:'Database tools',phpunit:'PHP test tools',
    sensitive_ext:'Data and log files',setup_php:'Installers',shell_probe:'Command script names',
    traversal:'Parent folders',vendor:'Code libraries',wordpress:'WordPress files',wp_login:'WordPress login',
    xmlrpc:'Remote publishing',java_pages:'Java pages (JSP)'
  };
  const safe=n=>Number.isSafeInteger(n)&&(n===0||n>=10);
  function measure(data){
    if(!data||!Array.isArray(data.kinds)||typeof data.partial!=='boolean'||typeof data.sampled!=='boolean'||
      (data.events!==null&&!safe(data.events)))return null;
    const fields={},seen=new Set();
    let selected=null,other404=0,remaining=data.events;
    for(const row of data.kinds){
      if(!row||typeof row.kind!=='string'||!safe(row.events)||!row.events||
        seen.has(row.kind)||remaining===null)return null;
      const {kind,events}=row;
      seen.add(kind);
      remaining-=events;
      if(Object.hasOwn(kinds,kind)){
        fields[kind]=events;
        selected=(selected??0)+events;
      }else if(kind!=='client'&&kind!=='server')other404+=events;
    }
    if(remaining!==null&&!safe(remaining))return null;
    return {total:data.events,selected,other404,rest:data.events===null?null:data.events-(selected??0)-other404,
      fields,partial:data.partial,sampled:data.sampled};
  }
  const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
  function series(index,end,kind){
    const days=Array.from({length:7},(_,i)=>{
      const day=shift(end,i-6),row=index.get(day);
      return {day,value:row?.fields[kind]??null,partial:row?.partial??false,observed:!!row,sampled:row?.sampled};
    });
    const eligible=days.filter(d=>!d.partial&&d.value!==null);
    return {days,eligible,total:eligible.length?eligible.reduce((sum,item)=>sum+item.value,0):null,
      estimated:eligible.some(d=>d.sampled)};
  }
  function timeline({bins,coverage}){
    const values=new Map(bins);
    const cells=Array.from({length:288},(_,i)=>coverage.some(([a,b])=>a<=i&&b>i)?
      (values.get(i)??null):undefined);
    const covered=cells.filter(v=>v!==undefined).length;
    const peak=Math.max(0,...values.values());
    const firstPeak=peak?cells.indexOf(peak):cells.findIndex(v=>v!==undefined);
    return {cells,covered,peak,firstPeak};
  }
  let choose=()=>{};
  if(typeof module!=='undefined')module.exports={measure,series,kinds,patterns,timeline};
  if(typeof window==='undefined')return;
  window.probeWatch={measure,patterns,choose:day=>choose(day),mount};
  const $=id=>document.getElementById('pw-'+id);
  const fmt=n=>n==null?'—':n.toLocaleString('en-CA');
  const label=(day,short=false)=>new Date(day+'T00:00Z').toLocaleDateString('en-GB',
    {timeZone:'UTC',day:'numeric',month:'short',year:short?undefined:'numeric'});
  const el=(tag,text,cls)=>{
    const item=document.createElement(tag);
    if(text!=null)item.textContent=text;
    if(cls)item.className='pw-'+cls;
    if(tag==='button')item.type='button';
    return item;
  };
  function demo(count){
    const show=devices=>{
      $('one').setAttribute('aria-pressed',String(devices===1));
      $('many').setAttribute('aria-pressed',String(devices===3));
      const items=[];
      for(let i=0;i<devices;i++){
        if(i)items.push(el('span','+'));
        items.push(el('b',fmt(Math.floor(count/devices)+(i<count%devices?1:0)),'pc'));
      }
      $('machines').replaceChildren(...items,el('span','→'),el('strong',fmt(count)+' requests'));
    };
    $('demo').hidden=!count;
    if(!count)return;
    $('one').onclick=()=>show(1);
    $('many').onclick=()=>show(3);
    show($('many').getAttribute('aria-pressed')==='true'?3:1);
  }
  function portReport(days){
    const windows=days.filter(d=>d.portWindow?.version===1);
    if(!windows.length){
      $('port-result').textContent='No five-day port summary has been published yet.';
      return;
    }
    const picker=$('window');
    picker.replaceChildren(...windows.map(d=>new Option(label(d.portWindow.start,true)+' – '+label(d.day),d.day)));
    $('port-picker').hidden=false;
    picker.onchange=()=>{
      const {sampled,requests,distinct,peakDistinct}=windows[picker.selectedIndex].portWindow;
      const area=$('port-result');
      if(requests==null){
        area.textContent='This block has too few matching requests to publish a breakdown.';
        return;
      }
      const stats=el('div',null,'counts');
      for(const [n,text] of [[requests,'requests'],[distinct,'different numbers'],[peakDistinct,'most in one minute']]){
        const cell=el('div');
        cell.append(el('b',fmt(n)),el('span',text));
        stats.append(cell);
      }
      area.replaceChildren(el('p',(sampled?'Estimated':'Recorded')+' · Host names with a port other than 80 or 443'),stats);
    };
    picker.onchange();
  }
  const clock=slot=>String(Math.floor(slot/12)).padStart(2,'0')+':'+String(slot%12*5).padStart(2,'0');
  function timing(day,report){
    $('detail').hidden=!report;
    $('no-detail').hidden=!!report;
    if(!report){
      $('no-detail').textContent='Only daily summaries are available for this date. There is no published five-minute pattern report.';
      return;
    }
    const {sampled,matches,missing,groups}=report;
    const {cells,covered,peak,firstPeak}=timeline(report);
    $('period').textContent=label(day)+' UTC · '+covered+' of 288 intervals measured';
    $('intro').textContent=(matches===null?'Daily count withheld':(sampled?'About ':'')+fmt(matches)+' requests matched one of 20 address patterns')+
      (missing===null?'. The 404 count is withheld.':'. Of these, '+fmt(missing)+' returned 404.')+
      ' This chart includes other response codes too.';
    if(peak&&matches){
      const share=(100*peak/matches).toFixed(1);
      $('intro').textContent+=' The busiest published five minutes accounted for '+fmt(peak)+
        ' of '+fmt(matches)+' matches ('+share+'% of the measured total).';
    }
    $('kind-rows').replaceChildren(...groups.map(({kind,matches,missing})=>{
      const tr=el('tr'),name=el('th',patterns[kind]);
      name.scope='row';
      tr.append(name,el('td',fmt(matches)),el('td',fmt(missing)));
      return tr;
    }));
    if(!groups.length){
      const tr=el('tr'),td=el('td',matches===0?'No matches recorded.':'No group met the publication rules.');
      td.colSpan=3;tr.append(td);$('kind-rows').append(tr);
    }
    const slots=$('slots'),slider=$('slider');
    slots.replaceChildren(...cells.map(v=>{
      const bar=el('i',null,v===undefined?'gap':v===null?'held':v===0?'zero':'hit');
      if(v)bar.style.setProperty('--height',String(100*v/peak)+'%');
      return bar;
    }));
    function read(i){
      const value=cells[i],range=clock(i)+'–'+clock(i+1)+' UTC';
      const text=range+' · '+(value===undefined?'Gap in coverage':value===null?'Count withheld':
        (sampled&&value?'≈ ':'')+fmt(value)+' matches');
      slider.value=String(i);
      slider.setAttribute('aria-valuetext',text);
      $('point').textContent=text;
      const start=Math.min(281,Math.max(0,i-3)), local=cells.slice(start,start+7);
      const max=Math.max(1,...local.map(v=>v??0));
      $('near').replaceChildren(...local.map((v,j)=>{
        const button=el('button'),t=start+j;
        const count=v===undefined?'Gap':v===null?'—':fmt(v);
        const bar=el('i',null,v===undefined?'gap':v===null?'held':v===0?'zero':'hit');
        if(v)bar.style.setProperty('--height',String(100*v/max)+'%');
        button.append(el('b',count),bar,el('span',clock(t)));
        button.setAttribute('aria-pressed',String(t===i));
        button.setAttribute('aria-label',clock(t)+' UTC · '+(v===undefined?'No coverage':v===null?'Count withheld':count+' matches'));
        button.onclick=()=>{
          read(t);
          $('near').querySelector('[aria-pressed="true"]').focus({preventScroll:true});
        };
        return button;
      }));
      slots.querySelector('.pw-here')?.classList.remove('pw-here');
      slots.children[i].classList.add('pw-here');
      $('prev').disabled=i===0;
      $('next').disabled=i===287;
    }
    slider.oninput=()=>read(+slider.value);
    $('prev').onclick=()=>read(Math.max(0,+slider.value-1));
    $('next').onclick=()=>read(Math.min(287,+slider.value+1));
    slots.onclick=e=>read(Math.min(287,Math.max(0,Math.floor(288*(e.clientX-slots.getBoundingClientRect().left)/slots.clientWidth))));
    $('peak').hidden=!peak;
    $('peak').onclick=()=>read(firstPeak);
    read(firstPeak);
  }
  function mount(http){
    if(!http?.days?.length){
      $('loading').textContent='No request history was loaded. Try the published CSV files below.';
      return;
    }
    const dates=new Map(http.days.map(d=>[d.day,d]));
    const index=new Map(http.days.map(d=>[d.day,measure(d.responses)]));
    const menu=$('day'),choices=$('choices');
    let key='config',end=headingDate();
    function headingDate(){return http.days.find(d=>index.get(d.day)?.selected)?.day??http.days[0].day;}
    const entries=Object.entries(kinds);
    for(const [kind,[name]] of entries){
      const btn=el('button');
      btn.dataset.kind=kind;
      btn.append(el('span',name),el('b'));
      btn.onclick=()=>{key=kind;render();};
      choices.append(btn);
    }
    menu.replaceChildren(...http.days.map(d=>new Option(label(d.day)+(index.get(d.day)?.partial?' · Partial':''),d.day)));
    function render(){
      const day=menu.value,report=index.get(day),value=report?.fields[key]??null;
      const [name,detail]=kinds[key];
      $('stamp').textContent=label(day)+' UTC'+(report?.partial?' · Partial':'')+(report?.sampled?' · Estimate':'');
      $('count').textContent=fmt(value);
      $('label').textContent=value? 'requests for addresses resembling '+name.toLowerCase()+' came back “not found”.':
        report?'No published count for '+name.toLowerCase()+'.':'No HTTP error report for this day.';
      $('reason').textContent=value?detail:report?'The group may have been empty or withheld. We can’t tell which.':'This gap stays out of comparisons.';
      $('share').textContent=report?.selected?
        fmt(report.selected)+' of '+fmt(report.total)+' HTTP errors ('+(100*report.selected/report.total).toLocaleString('en-CA',{maximumFractionDigits:1})+'%) fell in the published groups below.':
        report?.total===0?'No HTTP errors recorded.':'No published breakdown for these groups.';
      for(const b of choices.children){
        const n=report?.fields[b.dataset.kind];
        b.lastChild.textContent=fmt(n);
        b.setAttribute('aria-pressed',String(b.dataset.kind===key));
        b.style.setProperty('--share',String(n?100*n/report.selected:0)+'%');
      }
      const {days,eligible,total,estimated}=series(index,end,key);
      const peak=Math.max(...days.map(d=>d.partial?0:d.value??0));
      const bars=$('bars');
      if(bars.dataset.end!==end){
        bars.dataset.end=end;
        bars.replaceChildren(...days.map(d=>{
          const btn=el('button');
          btn.disabled=!dates.has(d.day);
          btn.append(el('b'),el('i'),el('span',label(d.day,true)));
          btn.onclick=()=>{menu.value=d.day;render();};
          return btn;
        }));
      }
      days.forEach(({day:stamp,value,partial,observed},i)=>{
        const bar=bars.children[i],skip=partial||value===null;
        const number=partial?'Part':fmt(value);
        bar.firstChild.textContent=number;
        bar.dataset.empty=String(skip);
        bar.setAttribute('aria-label',label(stamp)+' UTC · '+(partial?'Partial day':!observed?'Gap':value===null?'Count unpublished':fmt(value)+' requests'));
        bar.setAttribute('aria-pressed',String(stamp===day));
        bar.style.setProperty('--height',skip?'0%':100*value/peak+'%');
      });
      $('sum').textContent=(total?(estimated?'About ':'')+fmt(total)+' across '+eligible.length+' full '+(eligible.length===1?'day':'days')+' with published counts.':'No full days with a published count.')+
        ' Stripes mark gaps or partial days.';
      demo(value);
      timing(day,dates.get(day)?.probes);
    }
    choose=day=>{
      if(!dates.has(day)&&!Array.from(menu.options).some(o=>o.value===day))menu.add(new Option(label(day),day));
      end=day;menu.value=day;
      const fields=index.get(day)?.fields;
      key=fields&&Object.keys(fields).length?Object.keys(fields)[0]:'config';
      render();
    };
    menu.onchange=()=>{end=menu.value;render();};
    portReport(http.days);
    choose(end);
    $('live').hidden=false;
    $('loading').hidden=true;
    document.querySelector('.pw-picker').hidden=false;
  }
})();

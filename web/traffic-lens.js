/* These are independent daily totals. No event or visitor joins. */
(()=>{
  'use strict';
  const modes={requests:'HTTP requests',views:'Pageviews',counter:'Counter review',errors:'HTTP errors'};
  const dayLabel=day=>new Date(day+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const fmt=new Intl.NumberFormat('en-CA');
  const count=n=>Number.isSafeInteger(n)&&(n===0||n>=10);

  function reviews(packet){
    if(packet?.version!==1||!Array.isArray(packet.days))throw Error('Missing reviews');
    const result=new Map();
    for(const row of packet.days){
      const {day,eligible,short,distributed,kept}=row;
      const excluded=eligible-kept;
      const split=short===null&&distributed===null?excluded>=10:
        count(short)&&count(distributed)&&distributed+short===excluded;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||new Date(day+'T00:00Z').toISOString().slice(0,10)!==day||
         result.has(day)||!count(eligible)||!eligible||!count(kept)||!count(excluded)||!split)
        throw Error('Invalid counter review');
      result.set(day,{day,eligible,kept,short,distributed});
    }
    return result;
  }

  // Give leftover squares to the largest fractional shares. Keep the original
  // counts alongside the picture, including groups smaller than one square.
  function squares(counts){
    const total=counts.reduce((sum,n)=>sum+n,0);
    if(!Number.isSafeInteger(total)||total<=0||!counts.every(n=>Number.isSafeInteger(n)&&n>=0))
      throw Error('Invalid shares');
    const parts=counts.map(n=>100*n/total);
    const result=parts.map(Math.floor);
    const left=100-result.reduce((sum,n)=>sum+n,0);
    const order=parts.map((n,i)=>({i,rest:n-result[i]})).sort((a,b)=>b.rest-a.rest);
    for(const {i} of order.slice(0,left))result[i]++;
    return result;
  }

  // Use one contemporaneous set of released names. A corrected HTTP
  // snapshot must not be subtracted from an incompatible sealed comparison.
  function checkLabel(row,http){
    if(!row||!http)return null;
    const day=http.days.find(d=>d.day===row.day);
    if(!day||day.partial||day.checksPartial||day.sampled!==row.sampled)return null;
    const names=http.rows.filter(x=>x.day===row.day);
    if(names.reduce((total,r)=>total+r.requests,0)!==row.named)return null;
    const n=names.find(x=>x.family==='CoolCode checks')?.requests;
    return count(n)&&n>=10&&count(row.named-n)&&count(row.requests-n)&&row.requests>n?n:null;
  }

  // Error responses have their own sampling and coverage. No need to
  // match a browser report, a crawler name or a counter review.
  function errorDays(http,measure){
    const days=new Map();
    for(const {day,responses} of http.days){
      const value=measure(responses);
      if(value)days.set(day,value);
    }
    return days;
  }

  function picture(mode,row,omit=0){
    if(!row)return null;
    const groups=[];
    const add=(color,label,n,phrase,detail)=>groups.push({color,label,n,phrase,detail});
    let title,total,scope='';
    if(mode==='requests'){
      if(!count(omit)||omit>row.named)return null;
      total=row.requests-omit;
      title=omit?'other HTTP requests':'HTTP requests';
      add('violet','Automation labels',row.named-omit,'requests carried a known automation label.',
        'Cloudflare sees file requests even when JavaScript never runs. Software names can be copied.');
      add('mist','Other requests',row.requests-row.named,'requests had no published automation label.',
        'A bot can use a regular browser name. Labels seen fewer than ten times stay private.');
      scope=row.sampled?'Cloudflare · Estimates from sampled requests':'Cloudflare requests';
    }else if(mode==='errors'){
      total=row.total;
      if(!row.selected||row.selected+row.other404+row.rest!==total)return null;
      title='HTTP errors';
      add('orange','Probe Watch 404s',row.selected,'errors were “not found” replies in Probe Watch.',
        'These addresses resemble settings, backups, code records, site software, sign-ins or hidden files. Only published groups count here.');
      if(row.other404)add('violet','Other published 404s',row.other404,'errors were other published “not found” replies.',
        'A broken link or an old bookmark can lead to a missing page or file.');
      if(row.rest)add('mist','Remaining errors',row.rest,'errors fell outside the published 404 groups.',
        'This includes other error codes and any 404s without a public breakdown.');
      scope='Cloudflare · HTTP 400–599'+(row.sampled?' · Sampled estimates':'')+(row.partial?' · Partial day':'');
    }else if(mode==='views'){
      total=row.views;
      title='reported pageviews';
      const flagged=row.flagged!==undefined;
      if(flagged)add('violet','Automation signals',row.flagged,'pageviews showed signs of automation.',
        'Some crawlers run the same code as your browser. Others never send a pageview.');
      add('teal','Eligible opens',row.opens,'pageviews passed the first checks.',
        'These opens still face checks for sudden bursts and coordinated-looking activity.');
      add('mist',flagged?'Other views':'Other pageviews',total-row.opens-(row.flagged??0),
        'pageviews stayed out of the first count.',flagged?
          'This group includes refreshes and loads where the navigation type was unclear.':
          'This date has no separate count for automation. Refreshes can also land here.');
      scope='JavaScript reports'+(flagged?'':' · Automation breakdown unavailable');
    }else if(mode==='counter'){
      total=row.eligible;
      title='eligible opens';
      add('teal','Kept by counter',row.kept,'eligible opens stayed in the public count.',
        'A program can still get through. One person can also open several tools.');
      if(row.short===null){
        add('violet','Set aside',total-row.kept,'eligible opens were set aside after review.',
          'The archive withholds both reasons when a group is too small to publish.');
      }else{
        add('orange','Short bursts',row.short,'eligible opens fell in suspicious bursts.',
          'Many opens arrived close together. A popular link could also cause a rush.');
        add('violet','Distributed crawls',row.distributed,'eligible opens matched a distributed crawl pattern.',
          'Traffic spread across tools or networks can look ordinary one minute at a time.');
      }
      scope='Recorded exclusions only · Earlier days may have fewer checks';
      if(row.day==='2026-12-25')scope+=' · Different hours from the proxy comparison';
    }else return null;
    if(!count(total)||!total||groups.some(g=>!count(g.n)))return null;
    const sizes=squares(groups.map(g=>g.n));
    groups.forEach((g,i)=>g.size=sizes[i]);
    const partial=(mode==='requests'||mode==='views')&&row.day==='2026-12-25';
    if(partial)scope+=' · Partial day from '+(mode==='views'?'07:09':'07:09:07')+' UTC';
    return {title,total,groups,scope};
  }

  // Reuse the public, server-rendered case links. The HTTP study can cover
  // a different interval from an open review, so keep its counts separate.
  function caseOn(day,studies){
    return studies.filter(r=>r.day===day&&r.id.startsWith('auto-'+day+'-http-')&&
      /^[a-z0-9-]+$/.test(r.id)&&r.name&&count(r.requests)&&r.requests>=10)
      .sort((a,b)=>b.requests-a.requests)[0];
  }

  if(typeof module!=='undefined')module.exports={squares,picture,reviews,caseOn,checkLabel,errorDays};
  if(typeof window==='undefined')return;
  const el=(tag,text,cls)=>{
    const item=document.createElement(tag);
    if(text!=null)item.textContent=text;
    if(cls)item.className='tl-'+cls;
    return item;
  };
  function button(text,cls,click){
    const item=el('button',text,cls);
    item.type='button';
    item.onclick=click;
    return item;
  }
  function link(text,url){
    const a=el('a',text);
    a.href=url;
    return a;
  }
  let reviewFetch;
  const reviewUrl='./data/open-reviews.json';
  window.trafficLens=function(data){
    const root=document.getElementById('traffic-lens');
    if(!root)return;
    const comparisons=new Map(robotWatchRequests.comparisons(data.coverage||[]).map(row=>[row.day,row]));
    const studies=Array.from(document.querySelectorAll('.study[data-auto="http"]'),s=>({
      id:s.id,day:s.dataset.day,name:s.dataset.name,requests:Number(s.dataset.requests),
      missing:s.dataset.missing?Number(s.dataset.missing):null
    }));
    let counter=new Map(),errors=new Map(),loading=true,failed=false,http;
    const switcher=el('label',null,'checks'),toggle=el('input'),description=el('span');
    toggle.type='checkbox';
    toggle.id='omit-checks';
    toggle.onchange=()=>render();
    switcher.append(toggle,description);
    switcher.hidden=true;
    let mode=comparisons.size?'requests':'counter';
    const top=el('div',null,'top'),pick=el('label','UTC day','day'),day=el('select');
    const title=el('h2','Out of every 100…');
    title.id='tl-title';
    root.setAttribute('aria-labelledby',title.id);
    const buttons=el('div',null,'buttons');
    buttons.setAttribute('role','group');
    buttons.setAttribute('aria-label','What to count');
    for(const [key,label] of Object.entries(modes)){
      const item=button(label,'mode',()=>{if(mode!==key)toggle.checked=false;mode=key;render();});
      item.dataset.mode=key;
      if(key==='errors')item.disabled=true;
      buttons.append(item);
    }
    const content=el('div',null,'content'),bottom=el('div',null,'fact');
    pick.append(day);
    top.append(title,buttons,pick);
    const frame=el('div',null,'frame');
    frame.append(top,content,switcher,bottom);
    root.replaceChildren(frame);
    day.onchange=()=>{toggle.checked=false;render();};
    function dates(){
      const selected=day.value;
      const days=[...new Set([...comparisons.keys(),...counter.keys(),...errors.keys()])].sort().reverse();
      day.replaceChildren(...days.map(d=>new Option(dayLabel(d),d)));
      if(selected)day.value=selected;
      day.disabled=!days.length;
    }
    function fact(){
      const study=caseOn(day.value,studies);
      bottom.replaceChildren();
      if(mode==='errors'){
        const explore=link('Explore Probe Watch ↓','#probe-watch');
        explore.onclick=()=>{window.probeWatch.choose(day.value);};
        bottom.append(el('b','One machine or many?'),el('span','One program can send hundreds of requests. The total alone cannot identify a botnet.'),explore);
      }else if(study){
        const miss=count(study.missing)&&study.missing>0&&study.missing<=study.requests;
        const clue=miss?'About '+fmt.format(study.missing)+' of '+fmt.format(study.requests)+' requests using '+study.name+' got a 404 (page or file missing).':
          'About '+fmt.format(study.requests)+' requests used the name '+study.name+'.';
        bottom.append(el('b','Same day'),el('span',clue),link('Read the case →','#'+study.id));
      }else{
        bottom.append(el('b','Why different counts?'),el('span','One page can request dozens of files, report one view and add nothing to the counter.'),link('See an example ↓','#christmas-crawl'));
      }
    }
    function render(){
      root.hidden=!day.value;
      for(const b of buttons.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
      const isError=mode==='errors';
      const map=isError?errors:mode==='counter'?counter:comparisons;
      const source=map.get(day.value);
      const own=mode==='requests'?checkLabel(source,http):null;
      switcher.hidden=!own;
      if(!own)toggle.checked=false;
      if(own)description.textContent='Exclude '+fmt.format(own)+' requests labelled “CoolCode checks”'+
        (toggle.checked?' · Original total '+fmt.format(source.requests)+' · '+fmt.format(source.named)+' with automation labels':' · Our tests and monitors use these names.');
      const value=picture(mode,source,toggle.checked?own:0);
      content.replaceChildren();
      fact();
      if(!value){
        const note=el('div',null,'empty');
        note.setAttribute('role','status');
        const unavailable=mode==='counter'&&failed;
        const gap=!source?'No HTTP error report was published for this date.':
          source.total===0?'Cloudflare recorded no HTTP errors in this interval.':
          source.total===null?'The HTTP error total was withheld for this date.':
          'No Probe Watch group has a published figure for this date. Missing counts stay unknown.';
        note.append(el('p',isError?gap:mode==='counter'&&loading?'Reading counter reviews…':unavailable?
          'The counter archive could not be loaded. The other counts are available separately.':
          'No '+(mode==='counter'?'counter review':'comparison')+' was published for this date. Missing data does not mean zero traffic.'));
        const latest=[...map.keys()].sort().reverse().find(d=>!isError||picture(mode,map.get(d)));
        if(latest&&latest!==day.value){
          note.append(button('Show '+dayLabel(latest),'show',()=>{day.value=latest;render();}));
        }
        content.append(note);
        return;
      }
      const {title,total,groups,scope}=value;
      const eligible=comparisons.get(day.value)?.opens,reviewed=counter.get(day.value)?.eligible;
      const mismatch=day.value!=='2026-12-25'&&eligible!=null&&reviewed!=null&&eligible!==reviewed;
      const body=el('div',null,'body');
      const reading=el('div',null,'reading'),number=el('strong'),phrase=el('h3'),hint=el('p');
      reading.setAttribute('aria-live','polite');
      reading.setAttribute('aria-atomic','true');
      const score=el('div',null,'score');
      score.append(number,el('span',' / 100'));
      reading.append(score,phrase,hint);
      const grid=button('','grid',e=>{
        const target=e.target.dataset.index;
        select(target===undefined?(selected+1)%groups.length:Number(target));
      });
      grid.setAttribute('aria-label','Explore the 100 squares. Press to cycle through groups.');
      const legend=el('div',null,'legend');
      const choices=el('div',null,'choices');
      legend.append(el('b',fmt.format(total)+' '+title),choices,el('small',scope));
      if(mismatch&&(mode==='counter'||mode==='views'))legend.append(el('small','The two eligible totals differ. Compare each source separately.'));
      let selected=0;
      groups.forEach((g,i)=>{
        const item=button('','group',()=>select(i));
        item.dataset.tone=g.color;
        item.append(el('i'),el('span',g.label),el('b',fmt.format(g.n)));
        choices.append(item);
        for(let j=0;j<g.size;j++){
          const dot=el('i');
          dot.dataset.index=i;
          dot.dataset.tone=g.color;
          dot.setAttribute('aria-hidden','true');
          grid.append(dot);
        }
      });
      function select(i){
        selected=i;
        const group=groups[i];
        number.textContent=group.n>0&&group.size===0?'<1':group.n<total&&group.size===100?'>99':group.size;
        phrase.textContent=group.phrase;
        hint.textContent=group.detail;
        reading.dataset.tone=group.color;
        for(const [index,item] of Array.from(choices.children).entries())item.setAttribute('aria-pressed',String(i===index));
        for(const dot of grid.children)dot.classList.toggle('tl-active',Number(dot.dataset.index)===i);
      }
      select(0);
      body.append(reading,grid,legend);
      const note=el('div',null,'note');
      const links=el('span',null,'links');
      links.append(link('How the counts work',isError?'#probe-method':'#daily-method'),
        link(isError?'Probe Watch CSV ↓':'Daily CSV ↓',isError?'./data/probe-watch.csv':'./data/daily.csv'),
        link('Source data →',isError?'./data/requests.json':mode==='counter'?reviewUrl:'./data/archive.json'));
      links.children[1].download=isError?'probe-watch.csv':'robot-watch-daily.csv';
      note.append(el('span','Select a group. Each symbol is about 1%. One person or bot can generate many events.'),links);
      content.append(body,note);
    }
    dates();
    render();
    reviewFetch??=fetch(reviewUrl,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
      .then(res=>{if(!res.ok)throw Error('Missing counter archive');return res.json();}).then(reviews);
    reviewFetch.then(rows=>{counter=rows;},()=>{failed=true;}).finally(()=>{
      loading=false;
      dates();
      if(mode==='counter')render();
    });
    return source=>{
      http=source;
      if(window.probeWatch)errors=errorDays(http,window.probeWatch.measure);
      buttons.querySelector('[data-mode="errors"]').disabled=!errors.size;
      dates();
      if(!comparisons.size&&!counter.size&&errors.size)mode='errors';
      if(mode==='requests'||mode==='errors')render();
    };
  };
})();

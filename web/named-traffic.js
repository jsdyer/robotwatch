// Context about published software names only. Never assign an operator to
// independent firewall, Probe Watch or browser events.
(()=>{
  'use strict';
  const named=new Map([
    ['ShapBot','Parallel'],['meta-webindexer','Meta'],['Applebot','Apple'],
    ['SemrushBot','Semrush'],['SERankingBacklinksBot','SE Ranking'],
    ['Baiduspider','Baidu'],['Baiduspider-render','Baidu'],['AhrefsBot','Ahrefs'],
    ['Common Crawl','Common Crawl'],['Internet Archive','Internet Archive'],['DuckDuckGo','DuckDuckGo']
  ]);
  const sources=new Map([
    ['Parallel','https://parallel.ai/parallel-web-systems-bots'],
    ['Meta','https://developers.facebook.com/docs/sharing/webmasters/crawler/'],
    ['OpenAI','https://developers.openai.com/api/docs/bots'],
    ['Google','https://developers.google.com/crawling/docs/crawlers-fetchers/verify-google-requests'],
    ['Apple','https://support.apple.com/en-us/119829'],
    ['Perplexity','https://docs.perplexity.ai/docs/resources/perplexity-crawlers'],
    ['Amazon','https://developer.amazon.com/docs/amazonbot/amazonbot'],
    ['Common Crawl','https://commoncrawl.org/ccbot']
  ]);
  const fmt=n=>n.toLocaleString('en-CA');
  function operator(name,groups){
    for(const [company,families] of groups)if(families.includes(name))return company;
    return named.get(name)||null;
  }
  function catalogue(cases,groups){
    const index=new Map();
    const ordered=[...cases].sort((a,b)=>b.day.localeCompare(a.day)||b.requests-a.requests||a.family.localeCompare(b.family));
    for(const row of ordered){
      const name=row.family;
      if(!index.has(name))index.set(name,{company:operator(name,groups),rows:[]});
      index.get(name).rows.push(row);
    }
    return index;
  }
  function clock(i){
    const two=x=>String(x).padStart(2,'0');
    return two(Math.floor(i/4))+':'+two((i%4)*15);
  }
  function interval(bins,i){
    return clock(i)+'–'+clock(i+1)+' UTC · '+(bins[i]===null?'Count withheld':fmt(bins[i])+' requests');
  }
  function busiest(bins){
    if(!bins)return null;
    const visible=bins.filter(value=>value!==null);
    return visible.length?bins.indexOf(Math.max(...visible)):null;
  }
  if(typeof module!=='undefined'){
    module.exports={operator,catalogue,busiest,interval};
    return;
  }
  const $=id=>document.getElementById('nt-'+id);
  function node(tag,value,cls){
    const n=document.createElement(tag);
    if(value!=null)n.textContent=value;
    if(cls)n.className=cls;
    return n;
  }
  function timeline(bins){
    const start=busiest(bins);
    if(start===null)return node('p','No quarter-hour figures were published for this case.');
    const chart=node('figure',null,'nt-chart'),bars=node('div',null,'nt-bars');
    bars.setAttribute('aria-hidden','true');
    const output=node('output');
    output.htmlFor='nt-cursor';
    const input=node('input');
    input.type='range';input.id='nt-cursor';input.min=0;input.max=95;
    input.setAttribute('aria-label','Inspect requests in each 15-minute block');
    const ticks=node('div',null,'nt-ticks');
    for(const h of ['00','06','12','18','24 UTC'])ticks.append(node('span',h));
    for(const count of bins){
      const slot=node('i',null,count===null?'nt-gap':'');
      if(count!==null)slot.style.setProperty('--size',(count?100*count/bins[start]:0)+'%');
      bars.append(slot);
    }
    function select(i){
      input.value=i;
      bars.querySelector('.nt-selected')?.classList.remove('nt-selected');
      bars.children[i].classList.add('nt-selected');
      output.textContent=interval(bins,i);
      input.setAttribute('aria-valuetext',output.textContent);
    }
    bars.onclick=event=>{
      const rect=bars.getBoundingClientRect();
      select(Math.max(0,Math.min(95,Math.floor(96*(event.clientX-rect.left)/rect.width))));
    };
    input.oninput=()=>select(input.valueAsNumber);
    select(start);
    const note='Each bar covers 15 minutes.'+(bins.includes(null)?' Stripes mark withheld counts.':'');
    chart.append(output,bars,ticks,input,node('figcaption',note+' Drag to inspect the day.'));
    return chart;
  }
  function draw(row,company){
    const {family,requests,missing,redirects,top,partial,sampled}=row;
    const title=node('h3',family+(company?' · '+company:''));
    const status=node('p',row.day+' UTC · '+(partial?'Partial day':'Full day')+(sampled?' · Sampled estimates':''));
    const body=node('div',null,'nt-body'),summary=node('div');
    summary.append(node('b',fmt(requests)),node('p','HTTP requests used this name.'));
    if(top)summary.append(node('p',fmt(top.requests)+' went to /'+top.tool+'/ ('+
      (top.requests/requests*100).toFixed(1)+'%).'));
    const missingLabel=missing===null?'404 count unavailable':fmt(missing)+' returned 404 (page or file missing)';
    const redirectsLabel=redirects===null?'redirect count unavailable':fmt(redirects)+' redirects';
    summary.append(node('p',missingLabel+' · '+redirectsLabel+'.'));
    body.append(summary,timeline(row.bins));
    const links=node('div',null,'nt-links');
    const more=node('a','Open the '+family+' case →');
    more.href='./cases/'+row.id+'/';
    links.append(more);
    if(sources.has(company)){
      const source=node('a',company+' crawler documentation');
      source.href=sources.get(company);source.rel='noreferrer';links.append(source);
    }else{
      const guide=node('a','Explore the bot directory');
      guide.href='#field-guide';links.append(guide);
    }
    $('report').replaceChildren(title,status,body,links);
  }
  async function load(){
    try{
      const [response,model]=await Promise.all([fetch('./data/http-cases.json',{credentials:'omit',redirect:'error'}),
        import('./http-case-model.mjs')]);
      if(!response.ok)throw Error('Missing case file');
      const index=catalogue(model.caseArchive(await response.json()),robotWatchCrawlers.groups);
      if(!index.size){$('report').textContent='No automatic HTTP cases have been released yet.';return;}
      const name=$('name'),day=$('day');
      for(const [family,{company}] of index)name.add(new Option(family+(company?' · '+company:''),family));
      day.onchange=()=>{
        const group=index.get(name.value);
        draw(group.rows[day.selectedIndex],group.company);
      };
      name.onchange=()=>{
        day.replaceChildren();
        for(const row of index.get(name.value).rows)day.add(new Option(row.day,row.day));
        day.onchange();
      };
      name.onchange();
      $('pickers').hidden=false;
    }catch{
      $('report').textContent='The automatic case list could not load. The regular HTTP report is below.';
    }
  }
  if('IntersectionObserver' in window){
    const watcher=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){watcher.disconnect();load();}
    },{rootMargin:'240px'});
    watcher.observe(document.getElementById('named-traffic'));
  }else load();
})();

import {archive,chartBins,duration,gapLabel,redirectRange,directories,example,feeds,firstVisits,formats,gaps,hasReading,pct,questions,timeline} from './behaviour-model.mjs'

const section=document.getElementById('behaviour')
const history=section.dataset.mode==='history'
const $=id=>document.getElementById('bh-'+id)
const date=$('day'),family=$('family'),directory=$('directory'),feed=$('feed'),tool=$('tool'),flag=$('flag')
const values=$('values'),status=$('status'),tryIt=$('example'),retry=$('retry'),more=$('more')
const parameters=new URLSearchParams(location.search)
const q=parameters.get('watch')
let selected=Object.hasOwn(questions,q)?q:'gaps'
let released=null,days=[],matches=[],demo=false,limit=5
const n=value=>value==null?'—':value.toLocaleString('en-CA')
const share=value=>value>0 && value<.1?'<0.1%':value.toFixed(1)+'%'
const tags=d=>[d.partial?'Partial day':'',d.sampled?'Sampled':''].filter(Boolean).join(' · ')
const minute=s=>s.slice(0,16).replace('T',' ')+' UTC'

function el(tag,text,css){
  const node=document.createElement(tag)
  if(text!=null)node.textContent=text
  if(css)node.className=css
  return node
}

function pick(list,options,preferred){
  list.replaceChildren(...options.map(([value,label])=>new Option(label,value)))
  if(options.some(([key])=>key===preferred))list.value=preferred
}
for(const [list,options] of [[directory,directories],[feed,feeds]]){
  pick(list,Object.entries(options).map(([key,{label}])=>[key,label]),parameters.get('group'))
}
function cross(day,name,label){
  const link=el('a',label)
  const p=new URLSearchParams({watch:selected,'watch-day':day,name,group:selected==='feeds'?feed.value:directory.value})
  link.href=(history?'/robotwatch/':'/observatory/')+'?'+p+'#behaviour'
  return link
}
function meter(label,count,total,alt=false){
  const box=el('div',null,'bh-meter'+(alt?' bh-alt':''))
  const text=el('div',null,'bh-label')
  const rate=pct(count,total)
  text.append(el('span',label),el('b',rate==null?n(count):share(rate)))
  box.append(text)
  if(rate!=null){
    const track=el('span',null,'bh-track'),fill=el('span')
    track.setAttribute('aria-hidden','true')
    fill.style.width=rate+'%'
    track.append(fill)
    box.append(track,el('div',n(count)+' of '+n(total),'bh-sub'))
  } else box.append(el('div',count==null?'No public count':'No published share','bh-sub'))
  return box
}
function clock(reading,scales){
  const bins=chartBins(reading), step=24/bins.length
  const ceiling=scales[step], unit=step===1?'hour':'4-hour block'
  const hour=h=>String(h).padStart(2,'0')+':00'

  const box=el('div',null,'bh-clock')
  const columns=el('div',null,'bh-hours')
  const time=el('div',null,'bh-axis')
  const answer=el('div',null,'bh-sub')
  answer.setAttribute('aria-live','polite')
  columns.setAttribute('role','group')
  columns.setAttribute('aria-label','Checks per '+unit+' from midnight UTC. Use the arrow keys to change intervals.')
  const allHidden=bins.every(v=>v==null)
  box.append(el('b',n(reading.checks)+' checks'),el('span',reading.median==null?' · Median gap unavailable':' · '+n(reading.median)+' min median gap'))
  if(allHidden){
    box.append(el('div','Hourly counts withheld.','bh-sub'))
    return box
  }
  if(bins.some(v=>v>0))box.append(el('div','Scale · 0 to '+n(ceiling)+' checks per '+unit+' · UTC','bh-sub'))
  else box.append(el('div','Only quiet hours and withheld counts are shown.','bh-sub'))
  const choose=hour=>{
    Array.from(columns.children).forEach((button,i)=>{
      button.setAttribute('aria-pressed',i===hour)
      button.tabIndex=i===hour?0:-1
    })
    answer.textContent=columns.children[hour].title
  }
  for(const [i,v] of bins.entries()){
    const button=el('button'),bar=el('span')
    button.type='button'
    button.title=hour(i*step)+(step===1?'':'–'+hour((i+1)*step))+' UTC · '+(v==null?'No public count':n(v)+' checks')
    button.setAttribute('aria-label',button.title)
    if(v==null)bar.className='bh-missing'
    else if(v===0)bar.className='bh-zero'
    else bar.style.height=pct(v,ceiling)+'%'
    button.append(bar)
    button.onclick=()=>choose(i)
    button.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
      e.preventDefault()
      const j=e.key==='Home'?0:e.key==='End'?bins.length-1:i+(e.key==='ArrowLeft'?-1:1)
      if(columns.children[j]){
        choose(j)
        columns.children[j].focus()
      }
    }
    columns.append(button)
  }
  choose(bins.indexOf(Math.max(...bins.filter(v=>v!=null))))
  for(const t of (step===1?['00','06','12','18','24']:['00','04','08','12','16','20','24'])) time.append(el('span',t))
  box.append(columns,time,answer)
  return box
}

function entry({day,bot,row},scales){
  const box=el('div',null,'bh-entry')
  const label=el('div',null,'bh-who')
  if(history) {
    label.append(el('b',day))
    if(row && tags(row))label.append(el('div',tags(row),'bh-sub'))
  }else label.append(el('b',bot.family))
  box.append(label)
  if(!hasReading(bot,selected,selected==='feeds'?feed.value:directory.value)){
    box.append(el('div',!row?'No archive for this date.':'No public count.','bh-sub'))
    return box
  }
  if(!demo)label.append(cross(day,bot.family,history?'Compare names →':'See history →'))
  const data=el('div',null,'bh-details')
  if(selected==='gaps' || selected==='return'){
    const c=bot.directories[directory.value]
    if(selected==='gaps'){
      const ref=directories[directory.value]
      const gap=gapLabel(directory.value,c)
      if(gap)label.append(el('strong',gap,'bh-gap'))
      data.append(meter('In sitemap',c.listed,ref.listed),meter('Outside sitemap',c.unlisted,ref.unlisted,true))
    }else{
      data.append(meter('Also seen yesterday',row.previous?c.returning:null,c.distinct))
      const count=el('div')
      count.append(el('b',n(c.distinct)+' distinct pages'),el('div',n(c.repeats)+' extra requests today','bh-sub'))
      count.append(el('div','Median return · '+duration(c.medianReturn),'bh-sub'))
      if(!row.previous)count.append(el('div','No comparison day.','bh-sub'))
      data.append(count)
    }
  }else if(selected==='formats'){
    label.append(el('div',n(bot.success)+' successful GETs','bh-sub'))
    for(const [key,name] of Object.entries(formats))data.append(meter(name,bot.formats[key],bot.success,key!=='html'))
  }else if(selected==='efficiency'){
    label.append(el('div',n(bot.requests)+' requests · '+n(bot.bytes)+' bytes','bh-sub'))
    const range=redirectRange(bot)
    if(range){
      const estimate=el('div')
      estimate.append(el('b','Redirects · '+range),el('div','Exact count withheld','bh-sub'))
      data.append(estimate)
    }else data.append(meter('Redirects',bot.redirects,bot.requests,true))
    data.append(meter('Successful GETs',bot.success,bot.requests))
  }else if(selected==='feeds')data.append(clock(bot.feeds[feed.value],scales))
  box.append(data)
  return box
}
function races(){
  const groups=firstVisits(days,date.value)
  pick(tool,groups.map(g=>[g.key,g.tool+' · '+g.since.slice(0,10)]),tool.value)
  tool.parentNode.hidden=!groups.length
  const race=groups[tool.selectedIndex]
  if(!race){
    status.textContent='No qualifying race through '+date.value+' UTC. New listings need a first published visit to enter a race.'
    return
  }
  const peak=Math.max(1,...race.rows.map(r=>r.minutes))
  status.textContent='First seen in the catalogue · '+minute(race.since)+' · Longest wait shown sets the scale.'
  if(!demo){
    const link=el('a','Visit /'+race.tool+'/')
    link.href='/'+race.tool+'/'
    status.append(' ',link)
  }
  for(const r of race.rows){
    const line=el('div',null,'bh-entry')
    const description=el('div',null,'bh-label')
    description.append(el('span',r.day+' UTC'+(tags(r)?' · '+tags(r):'')),el('b',n(r.minutes)+' min'))
    const track=el('span',null,'bh-track'),fill=el('span')
    track.setAttribute('aria-hidden','true')
    fill.style.width=pct(r.minutes,peak)+'%'
    track.append(fill)
    const reading=el('div')
    reading.append(description,track)
    line.append(el('b','#'+r.rank+' · '+r.family),reading)
    values.append(line)
  }
}

function draw(){
  const study=questions[selected], records=selected==='gaps'||selected==='return'
  const key=selected==='feeds'?feed.value:directory.value
  Array.from($('tabs').children).forEach(b=>b.setAttribute('aria-pressed',b.value===selected))
  $('prompt').textContent=study.question
  $('guide').textContent=study.guide
  $('limits').textContent=study.note
  const source=records?directories[key]:selected==='feeds'?feeds[key]:null
  if(source){
    const link=el('a',source.label)
    link.href=source.href
    $('limits').append(' ',link)
  }
  $('controls').hidden=!days.length
  $('example-banner').hidden=!demo
  $('case').hidden=demo || !released?.caseReady
  if(!$('case').hidden)$('case-link').href='/robotwatch/cases/2026-12-25-mirendilbot/#directory-comparison'
  $('flag-box').hidden=selected!=='gaps' || !matches.length
  $('clock-key').hidden=true
  directory.parentNode.hidden=!records
  feed.parentNode.hidden=selected!=='feeds'
  family.parentNode.hidden=selected==='races' || !family.options.length
  tool.parentNode.hidden=true
  $('date-label').textContent=history || selected==='races'?'Through · UTC':'Day · UTC'
  more.hidden=true
  values.replaceChildren()
  if(!days.length){
    status.textContent=!retry.hidden?'The public file is unavailable. Try again or explore an example.':
      released?'Waiting for the first public day. Try the fictional example to see how the charts work.':'Looking for released days…'
    return
  }
  if(selected==='races')return races()
  const row=days.find(d=>d.day===date.value)
  const readings=history?timeline(days,date.value,family.value):row.bots
    .filter(bot=>(!family.value||family.value===bot.family) && hasReading(bot,selected,key))
    .sort((a,b)=>b.requests-a.requests)
    .map(bot=>({day:row.day,row,bot}))
  const available=readings.filter(r=>hasReading(r.bot,selected,key))
  const prefix=history?family.value+' · '+n(available.length)+' of '+n(readings.length)+' days with readings':
    [row.day+' UTC',tags(row),n(available.length)+(available.length===1?' name':' names')].filter(Boolean).join(' · ')
  if(!available.length) {
    status.textContent=prefix+' · No public counts for this selection. Try another date, name or group.'
    return
  }
  const scales={1:0,4:0}
  if(selected==='feeds'){
    $('clock-key').hidden=false
    for(const r of available){
      const bins=chartBins(r.bot.feeds[key]), step=24/bins.length
      scales[step]=Math.max(scales[step],...bins)
    }
    $('clock-key').textContent='A circle marks zero. A dash marks a missing count.'+(scales[1] && scales[4]?' Hourly and four-hour charts use different scales.':'')
  }
  status.textContent=prefix
  const visible=history?readings:readings.slice(0,limit)
  values.append(...visible.map(r=>entry(r,scales)))
  more.hidden=readings.length===visible.length
}

function reset(){
  limit=5
  draw()
}
function use(data){
  days=data.days
  matches=gaps(days)
  pick(flag,[['','Jump to a flagged gap · '+n(matches.length)],...matches.map((m,i)=>[
    String(i),m.day+' · '+m.label+' · '+m.family+' · '+directories[m.key].label+' · '+n(m.unlisted)+' outside'])])
  pick(date,days.map(d=>[d.day,d.day]),parameters.get('watch-day'))
  const names=[...new Set(days.flatMap(d=>d.bots.map(b=>b.family)))].sort()
  const key=selected==='feeds'?feed.value:directory.value
  const favoured=days.flatMap(d=>d.bots).find(b=>hasReading(b,selected,key))
  const requested=parameters.get('name')
  pick(family,[...(history?[]:[['','All names']]),...names.map(name=>[name,name])],
    names.includes(requested)?requested:history?favoured?.family:'')
  tryIt.textContent=demo?'Leave example':'Try a fictional example'
  tryIt.hidden=!demo && !!days.length
  retry.hidden=demo || !!released
  reset()
}

for(const [key,study] of Object.entries(questions)){
  const button=el('button',study.label)
  button.type='button'
  button.value=key
  button.onclick=()=>{
    selected=key
    reset()
  }
  $('tabs').append(button)
}
for(const input of [date,family,directory,feed,tool])input.onchange=reset
flag.onchange=()=>{
  const result=matches[flag.selectedIndex-1]
  if(!result)return
  date.value=result.day
  family.value=result.family
  directory.value=result.key
  flag.selectedIndex=0
  reset()
}
tryIt.onclick=()=>{
  demo=!demo
  use(demo?example():released??{days:[]})
}
more.onclick=()=>{
  limit+=10
  draw()
}
async function load(){
  retry.hidden=true
  tryIt.hidden=true
  draw()
  try {
    const response=await fetch($('file').getAttribute('href'),{credentials:'omit',referrerPolicy:'no-referrer'})
    if(!response.ok)throw Error()
    released=archive(await response.json())
  } catch {
    released=null
  }
  use(released??{days:[]})
}
retry.onclick=load
draw()
if('IntersectionObserver' in window){
  const observer=new IntersectionObserver(entries=>{
    if(!section.hidden && entries.some(e=>e.isIntersecting)){
      observer.disconnect()
      load()
    }
  },{rootMargin:'160px'})
  observer.observe(section)
}else load()

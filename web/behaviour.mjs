import {archive,directories,example,feeds,firstVisits,formats,gaps,hasReading,pct,questions,timeline} from './behaviour-model.mjs'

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
function clock(reading,ceiling){
  const box=el('div',null,'bh-clock')
  const columns=el('div',null,'bh-hours')
  const time=el('div',null,'bh-axis')
  const answer=el('div',null,'bh-sub')
  answer.setAttribute('aria-live','polite')
  columns.setAttribute('role','group')
  columns.setAttribute('aria-label','Hourly checks from 00 to 23 UTC. Use the arrow keys to change hours.')
  const allHidden=reading.bins.every(v=>v==null)
  box.append(el('b',n(reading.checks)+' checks'),el('span',reading.median==null?' · Median gap unavailable':' · '+n(reading.median)+' min median gap'))
  if(allHidden){
    box.append(el('div','Hourly counts withheld.','bh-sub'))
    return box
  }
  if(!reading.bins.some(v=>v>0))box.append(el('div','Only quiet hours and withheld counts are shown.','bh-sub'))
  const choose=hour=>{
    Array.from(columns.children).forEach((button,i)=>{
      button.setAttribute('aria-pressed',i===hour)
      button.tabIndex=i===hour?0:-1
    })
    answer.textContent=columns.children[hour].title
  }
  for(const [i,v] of reading.bins.entries()){
    const button=el('button'),bar=el('span')
    button.type='button'
    button.title=String(i).padStart(2,'0')+':00 UTC · '+(v==null?'No public count':n(v)+' checks')
    button.setAttribute('aria-label',button.title)
    if(v==null)bar.className='bh-missing'
    else if(v===0)bar.className='bh-zero'
    else bar.style.height=pct(v,ceiling)+'%'
    button.append(bar)
    button.onclick=()=>choose(i)
    button.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
      e.preventDefault()
      const j=e.key==='Home'?0:e.key==='End'?23:i+(e.key==='ArrowLeft'?-1:1)
      if(columns.children[j]){
        choose(j)
        columns.children[j].focus()
      }
    }
    columns.append(button)
  }
  choose(reading.bins.indexOf(Math.max(...reading.bins.filter(v=>v!=null))))
  for(const t of ['00','06','12','18','24']) time.append(el('span',t))
  box.append(columns,time,answer)
  return box
}

function entry({day,bot,row},ceiling){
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
      if(c.gap)label.append(el('strong','Gap flagged','bh-gap'))
      data.append(meter('In sitemap',c.listed,ref.listed),meter('Outside sitemap',c.unlisted,ref.unlisted,true))
    }else{
      data.append(meter('Also seen yesterday',row.previous?c.returning:null,c.distinct))
      const count=el('div')
      count.append(el('b',n(c.distinct)+' distinct pages'),el('div',n(c.repeats)+' extra requests today','bh-sub'))
      if(!row.previous)count.append(el('div','No comparison day.','bh-sub'))
      data.append(count)
    }
  }else if(selected==='formats'){
    label.append(el('div',n(bot.success)+' successful GETs','bh-sub'))
    for(const [key,name] of Object.entries(formats))data.append(meter(name,bot.formats[key],bot.success,key!=='html'))
  }else if(selected==='efficiency'){
    label.append(el('div',n(bot.requests)+' requests · '+n(bot.bytes)+' bytes','bh-sub'))
    data.append(meter('Redirects',bot.redirects,bot.requests,true),meter('Successful GETs',bot.success,bot.requests))
  }else if(selected==='feeds')data.append(clock(bot.feeds[feed.value],ceiling))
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
  const ceiling=selected==='feeds'?Math.max(0,...available.flatMap(r=>r.bot.feeds[key].bins)):0
  if(selected==='feeds'){
    $('clock-key').hidden=false
    $('clock-key').textContent=(ceiling?'Hourly checks · 0 to '+n(ceiling)+' per hour.':'No positive hourly counts released.')+' A circle marks zero. A dash marks a missing count.'
  }
  status.textContent=prefix
  const visible=history?readings:readings.slice(0,limit)
  values.append(...visible.map(r=>entry(r,ceiling)))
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
    String(i),m.day+' · '+m.family+' · '+directories[m.key].label+' · '+n(m.unlisted)+' outside'])])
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

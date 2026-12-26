import {airportGaps, baseline, experiments, missChance, published, readings, size} from './study-model.mjs'

const $=id=>document.getElementById(id)
const n=value=>value.toLocaleString('en-CA')
const el=(tag,text)=>{
  const node=document.createElement(tag)
  if(text!=null) node.textContent=text
  return node
}
const day=$('experiment-day'), family=$('experiment-family'), picker=$('experiment-list')
const results=$('experiment-results'), status=$('experiment-status'), more=$('experiment-more')
const odds=$('airport-chance'), picks=$('airport-picks')
const gap=$('airport-match'), archive=$('airport-gaps')
let data=baseline, current=0, ready=false, visible=5, matches=[]
gap.onchange=()=>{
  const match=matches[gap.selectedIndex-1]
  if(!match)return
  day.value=match.day
  family.value=match.family
  gap.selectedIndex=0
  choose()
}

function draw(){
  const k=+picks.value, chance=100*missChance(data.airport,k)
  $('airport-count').textContent=n(k)
  $('airport-odds').textContent=chance===0?'0%':chance<0.01?'<0.01%':chance.toFixed(2)+'%'
}
picks.oninput=draw

function describe(){
  const experiment=experiments[current]
  Array.from(picker.children).forEach((button,i)=>button.setAttribute('aria-pressed',current===i))
  $('experiment-question').textContent=experiment.question
  $('experiment-setup').textContent=experiment.setup
  if(current===0) $('experiment-setup').append(' All '+n(data.airport.listed)+' listed airports also had directory links on '+data.airport.date+'.')
  $('experiment-limits').textContent=experiment.limits
  $('experiment-groups').replaceChildren(...Object.entries(experiment.groups).map(([key,name])=>{
    const part=el('span',name+' · ')
    part.append(el('b',n(size(data,key))+(current?' cards':' airports')))
    return part
  }))
  archive.hidden=current!==0 || !matches.length
  odds.hidden=current!==0
  picks.max=Math.min(100,data.airport.listed+data.airport.unlisted)
  draw()
}

function row({family,values}){
  const record=el('div')
  record.className='experiment-row'
  record.append(el('h4',family))
  values.forEach((g,i)=>{
    const box=el('div')
    const name=Object.values(experiments[current].groups)[i]
    if(!g) box.append(el('b',name),el('div','— No public count'))
    else{
      const meter=el('div'), fill=el('span')
      meter.className='experiment-bar'
      meter.setAttribute('aria-hidden','true')
      fill.style.width=g.share+'%'
      meter.append(fill)
      const headline=el('div')
      headline.append(el('b',name),el('b',g.share>0 && g.share<0.1?'<0.1%':g.share.toFixed(1)+'%'))
      box.append(headline,meter,el('div',n(g.distinct)+' of '+n(g.total)+' · '+n(g.requests)+(g.requests===1?' request':' requests')))
      if(current===2) box.append(el('strong',g.order==null?'Order unavailable':g.order+'% in list order'))
    }
    record.append(box)
  })
  return record
}

function repaint(){
  if(!ready) return
  const packet=data.days.find(d=>d.day===day.value)
  const rows=readings(data,packet,experiments[current])
  const shown=family.value?rows.filter(r=>r.family===family.value):rows
  const notes=[]
  if(packet?.partial) notes.push('Partial day')
  if(packet?.sampled) notes.push('Sampled requests')
  if(current!==0 && packet?.edition) notes.push('Card edition '+packet.edition)
  $('experiment-flags').textContent=notes.join(' · ')
  if(!packet) status.textContent='Waiting for the first public day. You can explore the setup now.'
  else if(!packet.bots.length) status.textContent='No public observations for this day. Select another UTC day to compare names.'
  else if(current && !packet.edition) status.textContent='This day has no card measurements. Try Airports or choose a later day.'
  else if(!shown.length) status.textContent='No released figures for this selection. Try another name or day.'
  else {
    const label=shown.length===1?' name':' names'
    status.textContent=n(shown.length)+label+' · Bars show the share of different '+(current?'cards':'airports')+' requested in each group. Repeat requests count only in the totals.'
  }
  more.hidden=shown.length<=visible
  results.replaceChildren(...shown.slice(0,visible).map(row))
}
function choose(){
  visible=5
  repaint()
}
more.onclick=()=>{
  visible+=10
  repaint()
}
day.onchange=family.onchange=choose
for(const [i,e] of experiments.entries()){
  const button=el('button',e.name)
  button.prepend(el('span','0'+(i+1)))
  button.onclick=()=>{
    current=i
    describe()
    choose()
  }
  picker.append(button)
}
describe()

async function load(){
  const retry=$('experiment-retry')
  retry.hidden=true
  status.textContent='Reading the public study file…'
  try{
    const response=await fetch('./data/studies.json',{credentials:'omit',referrerPolicy:'no-referrer'})
    if(!response.ok) throw Error()
    data=published(await response.json())
    day.replaceChildren(...data.days.map(d=>new Option(d.day,d.day)))
    matches=airportGaps(data)
    gap.replaceChildren(new Option(matches.length+(matches.length===1?' match':' matches')+' · Select a day',''),
      ...matches.map((m,i)=>new Option([m.day,m.family,n(m.distinct)+' airports',m.partial?'Partial':'',m.sampled?'Sampled':''].filter(Boolean).join(' · '),String(i+1))))
    const requested=new URLSearchParams(location.search).get('study-day')
    if(data.days.some(d=>d.day===requested)) day.value=requested
    const names=[...new Set(data.days.flatMap(d=>d.bots.map(r=>r.family)))].sort()
    family.replaceChildren(new Option('All names',''),...names.map(name=>new Option(name,name)))
    $('experiment-controls').hidden=!data.days.length
    ready=true
    describe()
    choose()
    odds.open=!data.days.length
  }catch{
    status.textContent='The study file is unavailable. You can still explore the setup.'
    retry.hidden=false
    odds.open=true
  }
}
$('experiment-retry').onclick=load
const section=$('experiments')
if('IntersectionObserver' in window){
  const observer=new IntersectionObserver(entries=>{
    if(!section.hidden && entries.some(e=>e.isIntersecting)){
      observer.disconnect()
      load()
    }
  },{rootMargin:'160px'})
  observer.observe(section)
}else load()

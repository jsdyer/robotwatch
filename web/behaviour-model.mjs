// Both tools use the same definitions and the same delayed Robot Watch release.
// Frozen reference lists. Later editions need a new version and denominators.
export const directories = {
  flightweather: {label:'Flight Weather · airports', href:'/flightweather/airports/', listed:489, unlisted:2880},
  gamblingregulatorwatch: {label:'Gambling Regulator Watch · operators', href:'/gamblingregulatorwatch/records/', listed:186, unlisted:4217},
  lakeprofiles: {label:'Lake Profiles · stocking', href:'/lakeprofiles/stocking/', listed:2527, unlisted:192}
}
export const feeds = {
  latest:{label:'Latest updates',href:'/latest/feed.xml'},
  news:{label:'News',href:'/news/feed.xml'},
  notes:{label:'Field notes',href:'/field-notes/feed.xml'}
}
export const formats = {html:'HTML',json:'JSON',csv:'CSV',xml:'XML',download:'Downloads',other:'Other'}
export const questions = {
  gaps: {
    label:'Sitemap gaps', question:'Did a crawler skip every listed page?',
    guide:'We flag two patterns after 100 distinct pages outside the sitemap. A complete gap means no listed pages appeared. A wide gap means some did, but coverage outside exceeded coverage inside by at least 30 percentage points.',
    note:'These lists are frozen at 25 December 2026. Every listed page also had a directory link. Earlier visits, page differences or sampling could explain a gap. We cannot tell which link a crawler followed.'
  },
  return: {
    label:'Return visits', question:'Which pages drew a second look?',
    guide:'Count each record once today. The bar shows how many also appeared under that name the previous UTC day. Same-day repeats count extra requests.',
    note:'For each record we time the gap from its last visit on any earlier day to today’s first, as long as the archive has no missing days. Otherwise we use today’s first two different minutes with successful requests. The median needs at least ten records with gaps. A repeat could come from another machine.'
  },
  races: {
    label:'Discovery races', question:'Who reached a new tool first?',
    guide:'Start the clock when our catalogue check first spots a tool. Compare the first published successful request for its homepage under each name, through the chosen date.',
    note:'The catalogue check can be later than launch. Only names with at least ten successful requests across that tool in one day qualify. Earlier or smaller visits can be missing. Identical times share a place.'
  },
  formats: {
    label:'Pages vs files', question:'Do they prefer the page or the data?',
    guide:'Compare each format’s share of successful GET requests across CoolCode. One HTML page can point to many data files. Repeat downloads count here.',
    note:'We infer format from the address. HTML includes directories, JSON includes GeoJSON and JSONL, CSV includes TSV, and XML includes feeds. The Downloads group includes documents, spreadsheets, compressed files and databases. Older releases can group these under Other.'
  },
  efficiency: {
    label:'Redirects', question:'How often did the server point elsewhere?',
    guide:'Compare redirects and successful downloads with all requests under a name. Asking for a page without its final slash can trigger a second request.',
    note:'Redirects include HTTP 301, 302, 303, 307 and 308. Downloads count GET responses with status 200. Other responses and methods can account for the rest. A redirect count stays private if it reveals a group of 1–9 requests. For names with at least 1,000 requests, a range may still appear. Bytes include response headers.'
  },
  feeds: {
    label:'Feed checks', question:'How often does a crawler check for news?',
    guide:'Columns show checks by UTC hour, or in four-hour blocks when hourly figures are sparse. Compare the daily total with the typical gap between active minutes. Select a column for its count.',
    note:'A check is a GET or HEAD for this feed, whatever the response. The median interval needs ten different minutes with checks. Each active minute counts once. An hour with 1–9 checks stays private, even if the day’s total is high. A regular rhythm can come from many machines.'
  }
}
const count = n=>Number.isSafeInteger(n) && n>=0
const optional = n=>n==null || count(n)
const date = d=>typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
const name = n=>typeof n==='string' && n.length>0 && n.length<100
function require(value) {
  if(!value) throw Error('Unexpected behaviour archive')
}
export function archive(data) {
  require(data?.version===1 && Array.isArray(data.days))
  const dates = new Set()
  for(const row of data.days) {
    require(date(row.day) && !dates.has(row.day) && Array.isArray(row.bots) && Array.isArray(row.races))
    dates.add(row.day)
    const families = new Set()
    for(const b of row.bots) {
      require(name(b.family) && !families.has(b.family) && count(b.requests) && count(b.bytes) &&
        optional(b.success) && optional(b.redirects) && b.formats && b.directories && b.feeds)
      require(b.redirectBand==null || (count(b.redirectBand) && b.redirectBand<=9 && b.redirects==null && b.requests>=1000))
      families.add(b.family)
      for(const value of Object.values(b.formats)) require(optional(value))
      for(const [key,c] of Object.entries(b.directories)) {
        const ref=directories[key]
        require(Object.hasOwn(directories,key) && count(c.distinct) && [c.listed,c.unlisted,c.hits,c.repeats,c.returning,c.medianReturn].every(optional) &&
          c.listed<=ref.listed && c.unlisted<=ref.unlisted && (c.gap==null || typeof c.gap==='boolean'))
      }
      for(const [key,f] of Object.entries(b.feeds)) {
        require(Object.hasOwn(feeds,key) && count(f.checks) && optional(f.median) &&
          Array.isArray(f.bins) && f.bins.length===24 && f.bins.every(optional))
        require(f.groups==null || (Array.isArray(f.groups) && f.groups.length===6 && f.groups.every(optional)))
      }
    }
    for(const r of row.races) require(name(r.family) && typeof r.tool==='string' && r.tool.length<=80 &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.tool) && count(r.minutes) && typeof r.since==='string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/.test(r.since) && Number.isFinite(Date.parse(r.since)))
  }
  return {caseReady:data.caseReady===true,days:[...data.days].sort((a,b)=>b.day.localeCompare(a.day))}
}

export function firstVisits(days,end) {
  const byTool = new Map()
  for(const {day,races,sampled,partial} of days) {
    if(day>end) continue
    for(const r of races) {
      const key=r.tool+' '+r.since
      if(!byTool.has(key)) byTool.set(key,{key,tool:r.tool,since:r.since,byName:new Map()})
      const {byName}=byTool.get(key)
      if(!byName.has(r.family) || byName.get(r.family).minutes>r.minutes) byName.set(r.family,{...r,day,sampled,partial})
    }
  }
  return [...byTool.values()].map(({key,tool,since,byName})=>{
    const rows=[...byName.values()].sort((a,b)=>a.minutes-b.minutes || a.family.localeCompare(b.family))
    let place=1
    rows.forEach((r,i)=>{
      if(i && r.minutes!==rows[i-1].minutes) place=i+1
      r.rank=place
    })
    return {key,tool,since,rows}
  }).sort((a,b)=>b.since.localeCompare(a.since) || a.tool.localeCompare(b.tool))
}

export function gapLabel(key,cell) {
  if(cell.listed==null || cell.unlisted==null || cell.unlisted<100) return ''
  if(cell.gap===true && cell.listed===0) return 'Complete gap'
  const ref=directories[key]
  // Compare exact ratios, before rounding the displayed percentages.
  const delta=cell.unlisted*ref.listed-cell.listed*ref.unlisted
  return cell.listed>0 && 10*delta>=3*ref.listed*ref.unlisted?'Wide gap':''
}

export function duration(minutes) {
  if(minutes==null) return 'Unavailable'
  const d=Math.floor(minutes/1440), h=Math.floor(minutes/60)%24, m=minutes%60
  return [d && d+(d===1?' day':' days'),h && h+' hr',m && m+' min'].filter(Boolean).join(' ') || '0 min'
}

export function chartBins(feed) {
  return !feed.bins.some(n=>n>0) && feed.groups?.some(n=>n>0)?feed.groups:feed.bins
}

export function redirectRange(b) {
  if(b.redirects!=null || b.redirectBand==null || b.requests<1000) return null
  return b.redirectBand*10+'% to under '+(b.redirectBand+1)*10+'%'
}

export function gaps(days) {
  const flags=[]
  for(const {day,bots} of days) for(const b of bots) for(const [key,c] of Object.entries(b.directories)) {
    const label=gapLabel(key,c)
    if(label) flags.push({key,day,family:b.family,unlisted:c.unlisted,label})
  }
  return flags
}

export function hasReading(b,question,key) {
  if(!b) return false
  if(question==='gaps' || question==='return') return !!b.directories[key]
  if(question==='feeds') return !!b.feeds[key]
  return true
}

export function timeline(days,end,family) {
  const byDay=new Map(days.map(d=>[d.day,d]))
  const rows=[]
  const start=days.at(-1)?.day
  for(let i=0;i<14;i++) {
    const day=new Date(Date.parse(end)-i*86400000).toISOString().slice(0,10)
    if(day<start) break
    const row=byDay.get(day)
    rows.push({day,row,bot:row?.bots.find(b=>b.family===family)})
  }
  return rows
}

export function pct(n,total) {
  if(n==null || !total) return null
  return 100*n/total
}

// Explicitly opt-in, local-only teaching example. Never merge into the archive.
export function example() {
  const days=[]
  for(let i=0;i<3;i++) {
    const day='2000-01-0'+(i+1)
    const bots=['Lynx (example)','Heron (example)'].map((family,j)=>{
      const directoriesExample={}
      for(const key of Object.keys(directories)) {
        const listed=j?25+i*4:0, unlisted=110+i*20, distinct=listed+unlisted
        directoriesExample[key]={listed,unlisted,distinct,hits:distinct+20,repeats:20,returning:i?50+i*10:null,gap:!listed,medianReturn:i?1463+i*60:85}
      }
      const bins=Array.from({length:24},(_,h)=>j?(h%3===0?12:0):(h+i)%2===0?10:20)
      const checks=bins.reduce((n,m)=>n+m,0)
      return {family,requests:4000,bytes:60000000,redirects:j?800:200,success:j?3200:3800,directories:directoriesExample,
        formats:{html:j?1800:900,json:j?700:1500,csv:100,xml:j?400:1100,download:130,other:70},
        feeds:Object.fromEntries(Object.keys(feeds).map(k=>[k,{checks,median:j?5:4,bins}]))}
    })
    const races=i===0?bots.map(({family},j)=>({family,tool:'sample-atlas',since:day+'T10:00:00.000Z',minutes:j?80:23})):[]
    days.push({day,bots,races,sampled:false,partial:false,previous:!!i})
  }
  return archive({version:1,days})
}

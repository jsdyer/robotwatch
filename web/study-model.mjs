// Only the delayed public archive supplies observations. The catalogue is public at launch.
export const baseline = {airport:{date:'2026-12-25', listed:489, unlisted:2880}, cards:24, days:[]}
export const experiments = [
  {
    name:'Airports', question:'Does the robot reach airports outside the sitemap?',
    groups:{listed:'In the sitemap',unlisted:'Directory only'},
    setup:'The Flight Weather directory includes closed airports. Only open airports with an IATA or ICAO code qualified for this sitemap.',
    limits:'A sweep in directory order can pass through a run of unlisted airports. Prior visits, cached pages and differences between the airports can also affect the result. A gap alone cannot tell us where a robot found a link.'
  },
  {
    name:'Discovery', question:'Which way in works best?',
    groups:{links:'Links only',map:'Sitemap only',both:'Both routes'},
    setup:'Each group covers the same HTTP codes. The study page links to definitions, the sitemap lists examples and both routes lead to field notes. Differences in content could matter too.',
    limits:'A hit on a sitemap-only page is a clue. Another site could share the address, a robot could guess it, or a previous crawl could have saved it.'
  },
  {
    name:'Link order', question:'Does the robot read down the page?',
    groups:{forward:'Forward list',reverse:'Reverse list'},
    setup:'Two lists put the same lessons in opposite orders. Does the order we first see each card follow the list, even when we reverse it?',
    limits:'Order is the share of card pairs first seen in different UTC minutes that follow the order of that list. We need at least 10 distinct cards and 10 comparable pairs. Parallel downloads and sampling can obscure the sequence.'
  },
  {
    name:'Revisits', question:'Do changing pages get another look?',
    groups:{changing:'Weekly edition',stable:'Fixed edition'},
    setup:'One set of date cards uses Monday of the most recent site build week. Another keeps a fixed date. Compare the two across editions in the Observatory.',
    limits:'Repeated requests under a name can come from different programs. A request does not tell us whether the program noticed a change.'
  },
  {
    name:'File type', question:'Does a robot pick the page or the data?',
    groups:{html:'HTML pages',json:'JSON files'},
    setup:'Each lesson has a page for reading and a structured data file. Look for a name that reaches more of one format.',
    limits:'Some tools process only certain file types. A request tells us which address was asked for, even if the program never read the content.'
  },
  {
    name:'Robots.txt', question:'What happens beyond a “please skip” sign?',
    groups:{allowed:'Allowed',excluded:'Excluded'},
    setup:'The site’s robots.txt asks crawlers to skip one set of public cards. A matching set remains open for crawling. Compare requests to both.',
    limits:'Robots.txt gives crawlers advice. The cards remain public. Cached rules, human visits and borrowed names complicate the picture, especially at launch. A hit does not establish intent.'
  }
]

export function size(data,key){
  return data.airport[key] ?? data.cards
}
export function published(input){
  const date=d=>typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d))
  const count=n=>Number.isSafeInteger(n) && n>=0
  const keys=experiments.flatMap(e=>Object.keys(e.groups))
  if(input.version!==1 || !date(input.airport.date) || !Array.isArray(input.days) ||
     !keys.every(k=>count(size(input,k)) && size(input,k)>0)) throw Error('Invalid catalogue')
  for(const day of input.days){
    if(!date(day.day) || (day.edition!==null && !date(day.edition)) || !Array.isArray(day.bots)) throw Error('Invalid day')
    for(const bot of day.bots){
      if(typeof bot.family!=='string' || !bot.family || !bot.groups) throw Error('Invalid name')
      for(const [key,g] of Object.entries(bot.groups)){
        if(!keys.includes(key)) continue
        if(!count(g.requests) || !count(g.distinct) || g.distinct>size(input,key) ||
           g.order!=null && (!count(g.order) || g.order>100)) throw Error('Invalid measurement')
      }
    }
  }
  return {...input, days:[...input.days].sort((a,b)=>b.day.localeCompare(a.day))}
}

export function readings(data,day,experiment){
  if(!day || (experiment!==experiments[0] && !day.edition)) return []
  const keys=Object.keys(experiment.groups)
  return day.bots.map(({family,groups})=>{
    const values=keys.map(k=>{
      const g=groups[k]
      return g ? {...g, name:experiment.groups[k], total:size(data,k), share:100*g.distinct/size(data,k)} : null
    })
    return {family, values, requests:values.reduce((sum,g)=>sum+(g?.requests||0),0)}
  }).filter(r=>r.values.some(Boolean)).sort((a,b)=>b.requests-a.requests || a.family.localeCompare(b.family))
}

// Hypergeometric P(zero listed). The hypothetical picks are uniform without replacement.
export function missChance({listed,unlisted},draws){
  if(!Number.isInteger(draws) || draws<0 || draws>listed+unlisted) throw RangeError('Invalid number of picks')
  let p=1
  for(let i=0;i<draws && p;i++) p*=(unlisted-i)/(listed+unlisted-i)
  return p
}

// One candidate per declared name and UTC day. Only compare two published
// cells, even when the family was observed on other days or other paths.
export function airportGaps(data){
  return data.days.flatMap(d=>d.bots.flatMap(({family,groups})=>{
    const {listed,unlisted}=groups
    if(listed?.distinct!==0 || listed.requests!==0 || !(unlisted?.distinct>=100))return []
    return [{day:d.day, family, distinct:unlisted.distinct, partial:d.partial, sampled:d.sampled}]
  }))
}

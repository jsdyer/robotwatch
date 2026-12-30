// A fixed vocabulary is also the allowlist for permanent case links.
const names = new Set([
  'Googlebot','Bingbot','OAI-SearchBot','GPTBot','ClaudeBot','Claude-SearchBot','PerplexityBot',
  'Amazonbot','Amzn-SearchBot','Applebot','Bytespider','Common Crawl','Internet Archive',
  'DuckDuckGo','ShapBot','MirendilBot','RiverBot','KeenableBot','SemrushBot','meta-webindexer',
  'SERankingBacklinksBot','Baiduspider','Baiduspider-render','MJ12bot','AhrefsBot','SeltzSitemapFetcher'
])
const blocked = new Set(['site','robotwatch','noticeguide','pwncheck-kanon'])
const dayOf = time => new Date(time).toISOString().slice(0,10)
export const releaseDay = (now=Date.now()) => dayOf(now-2*86400000)
function check(ok) {
  if (!ok) throw Error('Invalid HTTP case')
}
function fields(value,keys) {
  check(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key)))
}
const count = n => Number.isSafeInteger(n) && (n===0 || n>=10)
const part = (n,total) => n===null || (count(n) && count(total-n))

// The private monitor sets both date bounds to the authenticated capture date.
export function validateHttpCase(item,last=releaseDay(),first='2026-12-25') {
  fields(item,['id','day','family','sampled','partial','requests','missing','redirects','peak','bins','top','gap','reasons'])
  const {id,day,family,sampled,partial,requests,missing,redirects,peak,bins,top,gap,reasons}=item
  check(typeof day==='string' && /^\d{4}-\d\d-\d\d$/.test(day) && day>=first && day<=last &&
    Number.isFinite(Date.parse(day)) && dayOf(Date.parse(day))===day)
  check(names.has(family) && id===day+'-http-'+family.toLowerCase().replace(' ','-'))
  check(typeof sampled==='boolean' && typeof partial==='boolean' && count(requests) && requests>0)
  check(part(peak,requests) && part(missing,requests) && part(redirects,requests) &&
    count(requests-(missing??0)-(redirects??0)))
  if (bins!==null) {
    check(Array.isArray(bins) && bins.length===96)
    let shown=0
    for (const bin of bins) {
      check(bin===null || count(bin))
      shown+=bin??0
    }
    check(count(requests-shown))
  }
  if (top!==null) {
    fields(top,['tool','requests'])
    check(typeof top.tool==='string' && top.tool.length<=80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(top.tool) &&
      !blocked.has(top.tool) && top.requests>=5000 && part(top.requests,requests))
  }
  if (gap!==null) {
    fields(gap,['unique','paired'])
    check(day>='2026-12-30' && count(gap.unique) && gap.unique>=100 && gap.unique<=missing && part(gap.paired,gap.unique))
  }
  const expected=[gap && 'gap',peak>=2000 && 'burst',requests>=50000 && 'volume',
    missing>=1000 && 'missing',redirects>=5000 && 'redirects',top && 'tool'].filter(Boolean)
  check(expected.length && Array.isArray(reasons) && reasons.length===expected.length &&
    expected.every((reason,i)=>reasons[i]===reason))
  return item
}

export function caseArchive(packet,now=Date.now()) {
  fields(packet,['version','cases'])
  check(packet.version===1 && Array.isArray(packet.cases))
  const last=releaseDay(now),seen=new Set()
  for(const item of packet.cases) {
    validateHttpCase(item,last)
    check(!seen.has(item.id))
    seen.add(item.id)
  }
  return packet.cases
}

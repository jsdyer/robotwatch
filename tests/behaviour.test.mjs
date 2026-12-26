import {test} from 'node:test'
import assert from 'node:assert/strict'
import {archive,chartBins,duration,formats,gapLabel,redirectRange,example,firstVisits,gaps,hasReading,pct,timeline} from '../web/behaviour-model.mjs'

test('The newest date comes first without modifying the source or mixing in the example',()=>{
  const start={version:1,days:[]}
  assert.deepEqual(archive(start),{days:[],caseReady:false})
  const rows=example().days.reverse()
  const saved=archive({version:1,days:rows,caseReady:true})
  assert.equal(saved.days[0].day,'2000-01-03')
  assert.equal(rows[0].day,'2000-01-01')
  assert.equal(saved.caseReady,true)
  assert.equal(archive({...start,caseReady:'true'}).caseReady,false)
  assert.deepEqual(start.days,[])
})

test('Missing observations stay distinct from zero and do not trigger flags',()=>{
  const {days}=example()
  const extra={...days[0].bots[0],family:'Another name',directories:{lakeprofiles:{gap:null}}}
  days[0].bots.push(extra)
  assert.equal(gaps(days).filter(m=>m.label==='Complete gap').length,9)
  assert.equal(gaps(days).filter(m=>m.label==='Wide gap').length,3)
  assert.equal(hasReading(extra,'gaps','flightweather'),false)
  assert.equal(hasReading(extra,'return','lakeprofiles'),true)
  assert.equal(pct(null,300),null)
  assert.equal(pct(32,null),null)
  assert.equal(pct(0,300),0)
  assert.equal(pct(0,0),null)
  assert.equal(pct(75,300),25)
})

test('Calendar windows preserve missing dates, other names and the selected endpoint',()=>{
  const {days}=example()
  const points=timeline([days[0],days[2]],days[0].day,days[0].bots[0].family)
  assert.equal(points.length,3)
  assert.equal(points[1].row,undefined)
  assert.equal(points[2].bot.family,days[0].bots[0].family)
  assert.equal(timeline(days,'2000-01-02','absent')[0].bot,undefined)
  assert.equal(timeline(days,'2000-02-01','absent').length,14)
})

test('Cumulative rankings handle ties, repeated visits, new tools and new editions',()=>{
  const {days}=example()
  const first=days[2].races[0]
  days[2].races.push({...first,family:'New name'})
  days[1].races.push({...first,minutes:first.minutes+1440},
    {...first,tool:'another-tool',minutes:1600},{...first,since:'2000-01-02T07:00:00.000Z'})
  const all=firstVisits(days,'2000-01-03')
  assert.equal(all.length,3)
  assert.equal(all[0].since,'2000-01-02T07:00:00.000Z')
  const past=firstVisits(days,'2000-01-01')
  assert.equal(past.length,1)
  assert.deepEqual(past[0].rows.map(r=>r.rank),[1,1,3])
  assert.equal(all.find(g=>g.tool===first.tool && g.since===first.since).rows.length,3)
  assert.equal(first.rank,undefined)
})

test('Reject invalid dates, unsafe links, negative measurements and malformed feed charts',()=>{
  for(const edit of [
    d=>{d.day='2000-01-32'},
    d=>{d.races[0].tool='//other.test'},
    d=>{d.bots[0].formats.json=-1},
    d=>{d.bots[0].formats.download=-1},
    d=>{d.bots[0].directories.flightweather.medianReturn=-1},
    d=>{d.bots[0].feeds.latest.groups=Array(7).fill(null)},
    d=>{d.bots[0].redirectBand=10},
    d=>{d.bots[0].feeds.latest.bins.pop()},
    d=>{d.bots[0].directories.flightweather.listed=10000}
  ]){
    const {days}=example()
    edit(days[2])
    assert.throws(()=>archive({version:1,days}))
  }
})

test('Wide gaps compare published coverage, with at least 100 unlisted records',()=>{
  const classify=(listed,unlisted,gap=false)=>gapLabel('flightweather',{listed,unlisted,gap})
  assert.equal(classify(0,100,true),'Complete gap')
  assert.equal(classify(0,100,false),'')
  assert.equal(classify(163,1824),'Wide gap') // 1/3 to 19/30 is exactly 30 percentage points.
  assert.equal(classify(163,1823),'')
  assert.equal(classify(null,1000),'')
  assert.equal(classify(50,null),'')
  assert.equal(gapLabel('lakeprofiles',{listed:10,unlisted:99}),'')
})

test('Return intervals and downloads are optional for old days',()=>{
  assert.equal(duration(0),'0 min')
  assert.equal(duration(1440),'1 day')
  assert.equal(duration(2965),'2 days 1 hr 25 min')
  assert.equal(duration(null),'Unavailable')
  assert.equal(formats.download,'Downloads')
  const {days}=example()
  delete days[1].bots[0].directories.flightweather.medianReturn
  delete days[1].bots[0].formats.download
  assert.equal(archive({version:1,days}).days.length,3)
})

test('Use four-hour counts only if hourly readings have no positive count',()=>{
  const bins=Array(24).fill(null),groups=[null,12,14,0,0,13]
  assert.equal(chartBins({bins}),bins)
  assert.equal(chartBins({bins,groups}),groups)
  bins[4]=10
  assert.equal(chartBins({bins,groups}),bins)
})

test('Only a withheld redirect count on a large enough day can have a range',()=>{
  const b={redirectBand:4,requests:1000,redirects:null}
  assert.equal(redirectRange(b),'40% to under 50%')
  assert.equal(redirectRange({...b,redirectBand:0}),'0% to under 10%')
  assert.equal(redirectRange({...b,redirects:400}),null)
  assert.equal(redirectRange({...b,requests:999}),null)
})

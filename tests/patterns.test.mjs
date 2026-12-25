import test from 'node:test';
import assert from 'node:assert/strict';
import http from '../web/requests.js';
import patterns from '../web/patterns.js';
const {timeline,findings,reading}=patterns;

const source={start:'2026-12-25',through:'2027-01-01',names:{bay:'Bay'},days:[]};
function day(day,missing,large,{partial=false,sampled=false,requests=100}={}){
  return {day,partial,sampled,bots:[
    {family:'SampleBot',requests,missing,large,tools:[{tool:'bay',requests:20}]},
    {family:'Another',requests:130,missing:100,large:20,tools:[]}
  ]};
}
source.days=[
  day('2026-12-25',100,0,{partial:true}),
  day('2026-12-26',0,null),
  {day:'2026-12-27',sampled:false,partial:false,bots:[]},
  day('2026-12-29',50,100,{requests:200}),
  day('2026-12-30',20,40,{sampled:true}),
  day('2026-12-31',null,45),
  day('2027-01-01',100,90)
].reverse();
const archive=http.read(source),view=http.select(archive);

test('Shares use just the chosen name each day and preserve the full UTC calendar',()=>{
  const series=timeline(view,'SampleBot','missing');
  assert.deepEqual(series.points.map(p=>p.amount),[100,0,null,null,25,20,null,100]);
  assert.equal(series.appearances,6);
  assert.equal(series.longest,4);
  assert.equal(series.runEnd,'2027-01-01');
  assert.deepEqual(series.repeated,{name:'Bay',days:6});
  assert.match(reading(series.points[0],'missing'),/Partial day/);
  assert.match(reading(series.points[1],'missing'),/0% · 0 of 100/);
  assert.match(reading(series.points[2],'missing'),/No published count/);
  assert.match(reading(series.points[3],'missing'),/No day/);
  assert.match(reading(series.points[6],'missing'),/withheld/);
});
test('A partial day, an unpublished value or a skipped date cannot create a day-to-day change',()=>{
  const series=timeline(view,'SampleBot','missing');
  assert.equal(series.change.delta,-5);
  const notes=findings('SampleBot',series,'missing').join(' ');
  assert.match(notes,/estimated.*down 5.0 percentage points.*25.0% on 29 Dec 2026.*20.0% on 30 Dec 2026/);
  assert.match(notes,/Bay on 6 dates/);
  const watched=timeline(view,'SampleBot','large');
  assert.equal(watched.points[1].amount,null);
  assert.equal(watched.change.delta,45);
  assert.equal(watched.change.to.day,'2027-01-01');
});
test('A single published day stands on its own, and a name with no report remains unknown',()=>{
  const one=http.select(archive,[],'2026-12-26');
  const sample=timeline(one,'SampleBot','requests');
  assert.equal(sample.change,null);
  assert.equal(sample.repeated,undefined);
  assert.equal(sample.points[0].amount,100);
  const unknown=timeline(one,'Other','large');
  assert.equal(unknown.appearances,0);
  assert.equal(unknown.points[0].amount,null);
});
test('Weekly and exact-name selections retain their date boundaries and guard small shares',()=>{
  const weekly=http.select(archive,['Another'],'7');
  const counts=timeline(weekly,'Another','requests');
  assert.equal(counts.points[0].day,'2026-12-26');
  assert.equal(counts.points.length,7);
  assert.equal(counts.change,null);
  const tiny=http.select(http.read({...source,days:[day('2026-12-25',10,99990,{requests:100000})]}));
  for(const [metric,pattern] of [['missing',/<0.1%/],['large',/>99.9%/]]){
    assert.match(reading(timeline(tiny,'SampleBot',metric).points[0],metric),pattern);
  }
});

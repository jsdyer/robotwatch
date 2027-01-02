import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import meter from '../web/allowance.js';

const published=JSON.parse(readFileSync(new URL('../web/data/requests.json',import.meta.url)));
const day='2026-12-30';
const records=meter.days(published);
const dec=published.days.find(p=>p.day===day);
test('published scripts and bots exclude CoolCode checks, without inferring withheld names',()=>{
  const r=meter.summary(records,day,'day','external');
  assert.deepEqual(r.value,{requests:138130,bytes:6518790142});
  assert.deepEqual(r.checks,{requests:108098,bytes:2468017890});
  assert.equal(r.value.bytes+r.checks.bytes+r.rest,r.all.bytes);
  assert.equal(r.all.bytes,10994211459);
  assert.equal(r.sampled,true);
  assert.equal(meter.summary(records,day,'day','bot:CoolCode checks'),null);
  assert.equal(meter.summary(records,day,'day','bot:ShapBot').value.bytes,5493328267);
});
test('deduct the monthly allowance once using decimal GB, without rounding to whole GB',()=>{
  const x=meter.cost(6518790142,5,5);
  assert.equal(x.share.toFixed(1),'130.4');
  assert.equal(x.extra.toFixed(2),'7.59');
  assert.equal(meter.cost(6518790142,0,5).extra.toFixed(2),'32.59');
  assert.equal(meter.cost(1,0,5).share,null);
  assert.equal(meter.cost(5e9,5,5).extra,0);
  for(const input of [-1,NaN,Infinity,null,'',1e90])assert.equal(meter.cost(6e9,input,5),null);
  assert.equal(meter.cost(6e9,5,NaN),null);
});
test('coverage excludes partial dates, missing names, other months and future dates',()=>{
  const clone=(day,props={})=>({...dec,day,...props});
  const list=meter.days({days:[clone('2026-12-31'),clone('2027-01-01'),clone('2027-01-02',{partial:true}),
    clone('2027-01-04',{bots:dec.bots.filter(b=>b.family!=='ShapBot')}),clone('2027-01-05')]});
  const r=meter.summary(list,'2027-01-04','month','bot:ShapBot');
  assert.deepEqual([r.days,r.wanted,r.value.bytes],[1,4,5493328267]);
  assert.equal(meter.summary(list,'2027-01-04','day','bot:ShapBot'),null);
});
test('an absent check series never becomes zero',()=>{
  const rows=meter.days({days:[{...dec,bots:dec.bots.filter(b=>b.family!=='CoolCode checks'),
    timeGrid:{...dec.timeGrid,checkTotal:null,checkBytes:null}}]});
  const r=meter.summary(rows,day,'day','external');
  assert.equal(r.rest,null);
  assert.equal(r.checks,null);
  assert.equal(r.value.requests,138130);
});
test('usage keeps over-reference values, missing groups, and zeroes separate from HTTP coverage',()=>{
  const rows=meter.usage({days:[{day,partial:true,allowance:{version:1,reads:1688,writes:null,calls:0}},
    {day:'2026-12-31',allowance:{version:1,reads:null,writes:null,calls:null}}]});
  assert.deepEqual(rows,[{day,values:[168.8,null,0],max:168.8}]);
});
test('separate D1 peaks at the January 3 UTC boundary, one continuous Worker series',()=>{
  const values=(day,reads,writes,calls)=>({day,allowance:{version:1,reads,writes,calls}});
  const rows=meter.usage({days:[values('2027-01-02',1270,170,21),
    values('2027-01-03',20,0,63),values('2027-01-04',15,null,42)]});
  assert.deepEqual(meter.peaks(rows),[
    {name:'Emergency · Rows read',day:'2027-01-03',value:2},
    {name:'Reporting · Rows read',day:'2027-01-02',value:127},
    {name:'Emergency · Rows written',day:'2027-01-03',value:0},
    {name:'Reporting · Rows written',day:'2027-01-02',value:17},
    {name:'Worker requests',day:'2027-01-03',value:6.3},
  ]);
});

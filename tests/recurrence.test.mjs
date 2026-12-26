import test from 'node:test';
import assert from 'node:assert/strict';
import {calendar,explain,index} from '../web/recurrence-model.mjs';

const day=(day,signals=[])=>({day,sampled:true,partial:false,signals});
const pair={kind:'split',family:'Googlebot',other:'Bingbot',volume:255,metric:60,tool:'planetpapers'};
const packet={version:1,cases:[],days:[day('2027-01-10'),day('2027-01-08',[pair])]};
const now=Date.parse('2027-01-12Z');

test('keep missing dates, unmatched selections and paired signals distinct',()=>{
  const data=index(packet,now);
  const dates=calendar(data,'2027-01-10','split','Bingbot');
  assert.deepEqual(data.names,['Bingbot','Googlebot']);
  assert.deepEqual(dates.map(d=>d.matches?.length),[1,undefined,0]);
  assert.deepEqual(calendar(data,'2027-01-08','rhythm','')[0].matches,[]);
  assert.match(explain(pair)[1],/higher for Googlebot by 60/);
  assert.match(explain({...pair,metric:100})[1],/100 percentage points/);
});
test('hold current dates, duplicate signals, unknown tools and unsafe names',()=>{
  assert.throws(()=>index(packet,now-1));
  for(const signals of [[pair,pair],[{...pair,other:'<tag>'}],[{...pair,tool:'unlisted'}]]){
    assert.throws(()=>index({...packet,days:[day('2027-01-08',signals)]},now));
  }
});
test('sitewide signals use minutes or requests and filter by either name in a pair',()=>{
  const active={kind:'continuous',family:'SemrushBot',other:null,volume:1170,metric:1180,tool:null};
  const pauses={...active,kind:'pauses',volume:65,metric:62};
  const files={...active,kind:'render',family:'Baiduspider',other:'Baiduspider-render',volume:67,metric:80};
  const series=(...signals)=>index({...packet,days:[day('2027-01-09',signals)]},now);
  const data=series(pauses,active,files);
  assert.deepEqual(calendar(data,'2027-01-09','render',files.other)[0].matches,[files]);
  assert.deepEqual(calendar(data,'2027-01-09','pauses',active.family)[0].matches,[pauses]);
  assert.match(explain(active)[1],/minutes with requests · 10 without/);
  assert.match(explain(pauses)[1],/First gap 65 min · Second gap 62 min · 3 min difference/);
  assert.match(explain(files)[1],/67 combined requests .* 80 to under 90 percentage points/);
  for(const bad of [{...active,metric:1200},{...active,volume:1181},{...active,tool:'planetpapers'},
    {...pauses,volume:68},{...pauses,metric:44},{...files,metric:78},{...files,other:'Googlebot'},
    {...files,volume:39},{...files,family:files.other}]){
    assert.throws(()=>series(bad));
  }
});

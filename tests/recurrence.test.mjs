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

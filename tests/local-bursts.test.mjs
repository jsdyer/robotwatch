import test from 'node:test';
import assert from 'node:assert/strict';
import localBursts from '../web/local-bursts.js';

const csv=rows=>['tool,minute,views,screened,flagged',...rows.map(([name,t,n])=>name+',2026-01-'+t+'Z,'+n+',0,0')].join('\n');
const sample=csv([['alpha','03T00:01',4],['alpha','03T00:04',7],['beta','03T00:04',4],['beta','03T00:05',7]]);

test('small spikes only appear with an explicit local minimum',()=>{
  assert.deepEqual(localBursts.detect(sample),[]);
  for(const minimum of [0,9,10.5,500000000,NaN,Infinity]){
    assert.throws(()=>localBursts.detect(sample,minimum),/whole number/);
  }
  const [a,b]=localBursts.detect(sample,11);
  assert.equal(a.peak,11);
  assert.equal(a.bins[0],11);
  assert.equal(localBursts.endTime(a),'00:04');
  assert.deepEqual(localBursts.overlap(a,b),{gap:1,shared:1});
});

test('overlapping windows can have no active minutes in common',()=>{
  const [a,b]=localBursts.detect(csv([['alpha','03T00:01',100],['beta','03T00:02',100]]));
  assert.deepEqual(localBursts.overlap(a,b),{gap:1,shared:0});
});

test('UTC midnight separates runs, identical clock times on other days are distinct, and tied peaks use the first',()=>{
  const [a,b]=localBursts.detect(csv([['alpha','02T23:59',10],['alpha','03T00:00',10],['alpha','03T00:05',10],['beta','04T00:00',10]]),10)
    .filter(r=>r.day!=='2026-01-02');
  assert.equal(a.views,20);
  assert.equal(localBursts.endTime(a),'00:00');
  assert.deepEqual(localBursts.overlap(a,b),{gap:1440,shared:0});
});

test('malformed dates, duplicate minutes and impossible screening counts stay invalid',()=>{
  for(const input of [sample.replace('03T00','32T00'), sample.replace('01Z','04Z'),sample.replace(',4,0,0',',4,0,1')]){
    assert.throws(()=>localBursts.detect(input,10));
  }
});

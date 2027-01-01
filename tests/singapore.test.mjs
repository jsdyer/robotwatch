import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
const {series,compare,describe}=createRequire(import.meta.url)('../web/singapore.js');
const packet=(day,sin)=>({day,workerStudy:{version:1,hours:Array(24).fill(200),singapore:Array(24).fill(sin),peak:null}});
test('The share uses the same hours on both sides and skips unpublished values',()=>{
  const today=packet('2027-01-01',40);
  today.workerStudy.hours[1]=today.workerStudy.singapore[1]=null;
  today.workerStudy.singapore[4]=null;
  today.workerStudy.singapore[8]=60;
  const view=compare(series({days:[today]}),today.day);
  assert.equal(view.matched,22);
  assert.equal(view.total,4400);
  assert.equal(view.sin,900);
  assert.equal(view.focus,8);
  assert.match(describe(view.slots[1],1),/No published worldwide/);
  assert.match(describe(view.slots[4],4),/withheld or missing/);
  assert.match(describe(view.slots[8],8),/60 of 200/);
});
test('Only the preceding seven calendar dates at the same hour contribute to the median',()=>{
  const days=['24','25','26','29','31'].map((d,i)=>packet('2026-12-'+d,10*(i+1)));
  days.push(packet('2027-01-01',100),packet('2027-01-02',100));
  days[1].workerStudy.singapore[1]=days[2].workerStudy.singapore[1]=null;
  const {slots}=compare(series({days}),'2027-01-01');
  assert.equal(slots[0].count,4);
  assert.equal(slots[0].median,35);
  assert.equal(slots[1].count,2);
  assert.equal(slots[1].median,null);
});
test('No paired observations means an unknown share',()=>{
  const today=packet('2027-01-01',null);
  assert.equal(compare(series({days:[today]}),today.day).share,null);
  for(const invalid of [9,199,'40',false,210]){
    assert.throws(()=>series({days:[packet('2027-01-01',invalid)]}));
  }
});

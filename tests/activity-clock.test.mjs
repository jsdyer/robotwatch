import {test} from 'node:test';
import assert from 'node:assert/strict';
import clock from '../web/activity-clock.js';

const stamp=n=>new Date(Date.parse('2027-01-01')+n*86400000).toISOString().slice(0,10);
const hourly=n=>Array(24).fill(n);
function packet(i,n=100){
  return {day:stamp(i),partial:false,timeGrid:{version:1,sampled:false,requests:hourly(n),named:hourly(50),checks:hourly(10)}};
}
test('calendar boundaries retain missing, partial, withheld and measured zero as separate states',()=>{
  const first=packet(0),partial=packet(1),last=packet(3);
  partial.partial=true;
  last.timeGrid.requests[7]=0;
  first.timeGrid.requests[11]=null;
  first.timeGrid.requests[7]=1000;
  const {rows,full,summary}=clock.report([last,first,partial],stamp(3));
  assert.deepEqual(rows.map(r=>r.day),[0,1,2,3].map(stamp));
  assert.equal(rows[0].cells[11],null);
  assert.equal(rows[1].reason,'Partial date');
  assert.equal(rows[2].reason,'No hourly coverage');
  assert.equal(rows[3].cells[7],0);
  assert.deepEqual(full,[rows[3]]);
  assert.equal(summary.total,2300);
  assert.deepEqual(summary.quiet,[7]);
  assert.deepEqual(clock.observed(rows,7),{n:2,sum:1000,mean:500,sampled:false});
  assert.equal(clock.observed(rows,11).n,1);
});
test('unpublished values cannot create a zero profile or contribute to a comparison',()=>{
  const day=packet(2);
  day.timeGrid.named=hourly(null);
  day.timeGrid.namedTotal=null;
  const report=clock.report([day],stamp(2),7,'named');
  assert.equal(report.summary,null);
  assert.equal(report.change,null);
  assert.equal(clock.observed(report.rows,0),null);
  assert.equal(clock.report([],stamp(2)),null);
  assert.equal(clock.report([day],'2027-02-30'),null);
});
test('checking exclusions subtracts only paired cells, never a daily figure or a suppressed remainder',()=>{
  const today=packet(10),old=packet(1);
  old.timeGrid.checks=null;
  old.timeGrid.checkTotal=240;
  today.timeGrid.checks[0]=null;
  today.timeGrid.checks[3]=50;
  assert.equal(clock.series(old,'requests',true),null);
  assert.equal(clock.series(today,'named',true)[0],null);
  assert.equal(clock.series(today,'requests',true)[1],90);
  assert.equal(clock.series(today,'named',true)[1],40);
  assert.equal(clock.series(today,'named',true)[3],0);
  assert.equal(clock.report([old],stamp(1)).hasChecks,false);
  assert.equal(clock.report([today],stamp(10)).hasChecks,true);
  today.timeGrid.checks[1]=49;
  assert.equal(clock.series(today,'named',true),null);
  today.timeGrid.checks[1]=80;
  assert.equal(clock.series(today,'named',true),null);
});
test('same-hour totals and split peaks use only comparable full dates, independent of order',()=>{
  const days=[0,1,2,3,4,5].map(i=>packet(i));
  days[0].timeGrid.requests[4]=1000;
  days[1].timeGrid.requests[4]=500;
  days[2].timeGrid.requests[7]=7000;
  days[3].timeGrid.requests[6]=null;
  days[4].timeGrid.requests[17]=1200;
  days[5].timeGrid.requests[17]=1000;
  days[5].timeGrid.sampled=true;
  const r=clock.report(days.reverse(),stamp(5));
  assert.equal(r.full.length,5);
  assert.equal(r.summary.sampled,true);
  assert.equal(r.summary.sums[17],2500);
  assert.equal(r.summary.busy[0],7);
  assert.equal(r.change.first.sampled,false);
  assert.equal(r.change.last.sampled,true);
  assert.deepEqual(r.change.first.busy,[4]);
  assert.deepEqual(r.change.last.busy,[17]);
  assert.equal(r.change.first.sums[7],200);
  assert.equal(r.change.last.sums[7],200);
  assert.equal(clock.report(days,stamp(3),7).change,null);
});
test('windows extend beyond the first week and preserve all ties, including entirely quiet days',()=>{
  const days=Array.from({length:42},(_,i)=>packet(i,0));
  const {summary,rows}=clock.report(days,stamp(39),28);
  assert.equal(rows.length,28);
  assert.equal(rows[0].day,stamp(12));
  assert.equal(summary.total,0);
  assert.equal(summary.busy.length,24);
  assert.equal(summary.quiet.length,24);
  assert.equal(clock.report(days,stamp(1),7).rows.length,2);
});
test('malformed hourly arrays stay out of the profile',()=>{
  for(const value of [1,-1,'100',false,undefined,1.5,Number.MAX_SAFE_INTEGER+1]){
    const day=packet(0);
    day.timeGrid.requests[3]=value;
    assert.equal(clock.series(day,'requests',false),null);
  }
  const day=packet(0);
  day.timeGrid.requests.pop();
  assert.equal(clock.series(day,'requests',false),null);
  assert.equal(clock.series(day,'named',false).length,24);
});

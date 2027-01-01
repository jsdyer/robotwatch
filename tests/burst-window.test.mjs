import test from 'node:test';
import assert from 'node:assert/strict';
import b from '../web/burst-window.js';
const old={peak:355,bins:{0:355,1:84}};
test('an earlier blank is not evidence of a quiet period, even if an older count exists',()=>{
  const r={...old,bins:{...old.bins,'-2':17}};
  assert.equal(b.contrast(r),null);
  assert.equal(b.range([r]).start,0);
  assert.equal(b.range([r]).end,1);
  assert.equal(b.label(b.reading(r,-1)),'No comparable reading');
});
test('verified low, no reports, and a numeric baseline stay distinct',()=>{
  const status={'-1':'low',0:'count'};
  assert.deepEqual(b.contrast({...old,blockStatus:status}),
    {before:'Fewer than 10 views',peak:355,checked:true,low:true,increase:null});
  assert.equal(b.contrast({...old,blockStatus:{...status,'-1':'zero'}}).before,'0 recorded views');
  assert.equal(b.contrast({...old,blockStatus:{...status,'-1':'count'}}),null);
  const row={peak:301,bins:{'-1':15,0:301}};
  assert.equal(b.contrast(row).checked,false);
  assert.equal(b.contrast(row).increase,286);
  assert.equal(b.contrast({...row,blockStatus:{0:'count'}}),null);
  assert.equal(b.contrast({...row,blockStatus:{'-1':'count',0:'count'}}).checked,true);
});
test('a gap in either check stops a replay and no missing observation is plotted as zero',()=>{
  const partial={...old,blockStatus:{'-1':'low'}};
  assert.equal(b.contrast(partial),null);
  assert.equal(b.sequence(partial).size,1);
  const first={peak:301,bins:{0:301,'-1':15}};
  const dual=b.range([first,old]);
  assert.equal(dual.start,-1);
  assert.equal(dual.end,1);
  assert.equal(dual.series[1].has(-1),false);
  assert.equal(dual.series[0].has(1),false);
  assert.equal(b.reading({...old,bins:{0:355,'-1':5}},-1),null);
});

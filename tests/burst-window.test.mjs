import test from 'node:test';
import assert from 'node:assert/strict';
import b from '../web/burst-window.js';
import {readFileSync} from 'node:fs';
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
test('Care Compass starts at 374 views with no evidence of quiet traffic on either side',()=>{
  const archive=JSON.parse(readFileSync(new URL('../web/data/archive.json',import.meta.url)));
  const row=archive.cases.find(r=>r.id==='2026-12-29-carecompass-1');
  const {start,end,series}=b.range([row]);
  assert.deepEqual([start,end],[-1,2]);
  assert.deepEqual([-1,0,1,2].map(k=>series[0].get(k).count),[374,618,608,71]);
  assert.deepEqual(b.context(row),{first:374,before:null,after:null});
  assert.equal(b.contrast(row).checked,false);
});
test('show quieter context behind a rise without replacing the immediate comparison',()=>{
  const row={peak:618,bins:{'-2':27,'-1':374,0:618,1:608,2:71},
    blockStatus:{'-4':'zero','-3':'low','-2':'count','-1':'count',0:'count',1:'count',2:'count',3:'zero'}};
  assert.equal(b.contrast(row).before,'374 views');
  assert.deepEqual(b.context(row).before,{slot:-3,value:'Fewer than 10 views'});
  assert.deepEqual(b.context(row).after,{slot:3,value:'0 recorded views'});
  assert.deepEqual([...b.sequence(row).keys()].sort((a,c)=>a-c),[-4,-3,-2,-1,0,1,2,3]);
});
test('retain checked outer blocks across a gap but never replay through it in either direction',()=>{
  const row={peak:500,bins:{'-1':245,0:500,1:111,3:107},
    blockStatus:{'-8':'low','-1':'count',0:'count',1:'count',3:'count',8:'zero'}};
  const {series,start,end,playStart,playEnd}=b.range([row]);
  assert.deepEqual([start,end,playStart,playEnd],[-8,8,-1,1]);
  assert.equal(series[0].get(-8).kind,'low');
  assert.equal(series[0].has(-2),false);
  assert.equal(series[0].has(2),false);
  assert.equal(series[0].get(3).count,107);
  assert.equal(series[0].get(8).kind,'zero');
  assert.deepEqual(b.context(row),{first:245,before:null,after:null});
  const other={peak:355,bins:{'-3':44,'-2':80,'-1':150,0:355,1:110,2:99,3:88}};
  for(const rows of [[row,other],[other,row]]){
    const dual=b.range(rows);
    assert.deepEqual([dual.playStart,dual.playEnd],[-1,1]);
  }
});
test('an isolated peak has no replay even when verified context appears at both ends',()=>{
  const row={peak:355,bins:{0:355},blockStatus:{'-8':'zero',0:'count',8:'low'}};
  const view=b.range([row]);
  assert.deepEqual([view.start,view.end,view.playStart,view.playEnd],[-8,8,0,0]);
  assert.equal(view.series[0].size,3);
  assert.equal(b.contrast(row),null);
});

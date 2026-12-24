import test from 'node:test';
import assert from 'node:assert/strict';
import compare from '../web/trends.js';
const rows=Array.from({length:60},(_,i)=>({
 day:new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10),minutes:1440
}));
test('only neighbouring full windows can produce a comparison',()=>{
 for(const length of [1,7,30]){
  const archive={coverage:rows.slice(-length*2),cases:[]};
  assert.equal(compare(archive,length).previous.count,0);
  archive.coverage[0]={...archive.coverage[0],minutes:1439};
  assert.equal(compare(archive,length).recent,undefined);
  archive.coverage.shift();
  assert.equal(compare(archive,length).consecutive,length*2-1);
 }
 assert.equal(compare({coverage:[],cases:[]},7).consecutive,0);
});
test('compare burst frequency, volume, affected tools and evidence separately',()=>{
 const row={tool:'first',day:rows.at(-1).day,peak:115,views:130,flags:119,checked:130,kind:'direct'};
 const archive={coverage:rows,cases:[row,{...row,kind:'unknown',flags:null,checked:null},
  {...row,tool:'second',day:rows.at(-7).day},{...row,day:rows.at(-8).day}]};
 const {recent,previous}=compare(archive,7);
 assert.deepEqual([recent.count,recent.views,recent.tools,recent.peak,recent.screened,recent.flagged],[3,390,2,115,260,238]);
 assert.equal(previous.count,1);
 assert.equal(compare(archive,1).previous.count,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import requests from '../web/requests.js';
import lens from '../web/traffic-lens.js';
import probe from '../web/probe-watch.js';

const archive=JSON.parse(readFileSync(new URL('../web/data/archive.json',import.meta.url)));
const days=requests.comparisons(archive.coverage);
const packet=(...rows)=>({version:1,days:rows});
const row={day:'2026-12-30',eligible:250,short:20,distributed:190,kept:40};

test('100 squares include small remainders without losing the original counts',()=>{
  assert.deepEqual(lens.squares([1,1,1]),[34,33,33]);
  assert.deepEqual(lens.squares([0,12,28]),[0,30,70]);
  for(let n=10;n<500;n+=7)assert.equal(lens.squares([n,25,n*3]).reduce((a,b)=>a+b,0),100);
  assert.throws(()=>lens.squares([0,0]));
  assert.throws(()=>lens.squares([-10,50]));
  const small=lens.picture('requests',{requests:3000,named:10});
  assert.equal(small.groups[0].size,0);
  assert.equal(small.groups[0].n,10);
});

test('the published comparison supplies independent request and browser denominators',()=>{
  const first=days.find(d=>d.day==='2026-12-25');
  const network=lens.picture('requests',first);
  const views=lens.picture('views',first);
  assert.equal(network.total,first.requests);
  assert.equal(views.total,first.views);
  assert.match(network.scope,/sampled.*Partial day from 07:09:07 UTC/);
  assert.match(views.scope,/Partial day from 07:09 UTC/);
  assert.match(views.scope,/breakdown unavailable/);
  assert.deepEqual(views.groups.map(g=>g.n),[first.opens,first.views-first.opens]);
  for(const day of days)for(const id of ['requests','views']){
    const p=lens.picture(id,day);
    assert.equal(p.groups.reduce((s,g)=>s+g.n,0),p.total);
    assert.equal(p.groups.reduce((s,g)=>s+g.size,0),100);
  }
});

test('the error grid uses only published HTTP error groups, independent of pageviews',()=>{
  const http=requests.read(JSON.parse(readFileSync(new URL('../web/data/requests.json',import.meta.url))));
  const source=lens.errorDays(http,probe.measure);
  const example=lens.picture('errors',source.get('2026-12-30'));
  assert.equal(example.total,20357);
  assert.deepEqual(example.groups.map(g=>g.n),[826,18533,998]);
  assert.equal(example.groups[0].size,4);
  assert.match(example.scope,/Sampled estimates/);
  assert.doesNotMatch(example.scope,/Partial day/);
  assert.match(lens.picture('errors',source.get('2026-12-25')).scope,/Partial day/);
  for(const row of source.values()){
    const grid=lens.picture('errors',row);
    if(!grid)continue;
    assert.equal(grid.groups.reduce((s,g)=>s+g.n,0),grid.total);
    assert.equal(grid.groups.reduce((s,g)=>s+g.size,0),100);
  }
});

test('an HTTP date can stand alone and an unpublished group is never a measured zero',()=>{
  const day='2027-05-01';
  const responses={partial:false,sampled:false,events:60,kinds:[{kind:'config',events:50}]};
  const source=lens.errorDays({days:[
    {day,responses},
    {day:'2027-05-02',responses:{...responses,kinds:[]}},
    {day:'2027-05-03',responses:{...responses,events:null,kinds:[]}},
    {day:'2027-05-04'}
  ]},probe.measure);
  const grid=lens.picture('errors',source.get(day));
  assert.equal(grid.total,60);
  assert.deepEqual(grid.groups.map(g=>g.n),[50,10]);
  assert.doesNotMatch(grid.scope,/Sampled estimates/);
  for(const date of ['2027-05-02','2027-05-03','2027-05-04'])
    assert.equal(lens.picture('errors',source.get(date)),null);
  assert.equal(lens.picture('errors',{total:60,selected:50,other404:10,rest:10}),null);
});

test('zero flags differ from unpublished detail and missing days',()=>{
  const d={views:120,opens:100};
  assert.deepEqual(lens.picture('views',d).groups.map(g=>g.n),[100,20]);
  assert.deepEqual(lens.picture('views',{...d,flagged:0}).groups.map(g=>g.n),[0,100,20]);
  assert.deepEqual(lens.picture('views',{...d,flagged:20}).groups.map(g=>g.n),[20,100,0]);
  assert.equal(lens.picture('views',{...d,flagged:30}),null);
  assert.equal(lens.picture('views',null),null);
  assert.equal(lens.picture('counter',null),null);
});

test('counter denominators come only from delayed reviews, preserving withheld reasons',()=>{
  const earlier={...row,day:'2026-12-29',short:null,distributed:null};
  const byDay=lens.reviews(packet(earlier,row));
  assert.equal(byDay.size,2);
  assert.equal(lens.reviews(packet()).size,0);
  assert.deepEqual(lens.picture('counter',byDay.get(row.day)).groups.map(g=>g.size),[16,8,76]);
  assert.deepEqual(lens.picture('counter',byDay.get(earlier.day)).groups.map(g=>g.n),[40,210]);
  for(const invalid of [packet(row,row),packet({...row,kept:41}),packet({...row,short:null}),
      packet({...row,short:9,distributed:201}),packet({...row,day:'2026-02-30'}),{}]){
    assert.throws(()=>lens.reviews(invalid));
  }
});

test('case cards prefer the busiest matching day, never a different day or external URL',()=>{
  const study={day:row.day,name:'Example',id:'auto-2026-12-30-http-example',requests:90};
  const studies=[{...study,requests:30},study,{...study,day:'2026-12-29',requests:200},
    {...study,id:'https://example.com/',requests:400}];
  assert.equal(lens.caseOn(row.day,studies),study);
  assert.equal(lens.caseOn('2026-12-28',studies),undefined);
});

test('remove matching self-check labels from both sides only on reconciled full days',()=>{
  const http=requests.read(JSON.parse(readFileSync(new URL('../web/data/requests.json',import.meta.url))));
  const source=days.find(d=>d.day==='2026-12-30');
  const own=lens.checkLabel(source,http);
  assert.equal(own,108098);
  const result=lens.picture('requests',source,own);
  assert.equal(result.total,221921);
  assert.deepEqual(result.groups.map(r=>r.n),[138130,83791]);
  assert.equal(lens.checkLabel({...source,named:source.named+1},http),null);
  assert.equal(lens.checkLabel({...source,sampled:!source.sampled},http),null);
  assert.equal(lens.checkLabel(days.find(d=>d.day==='2026-12-25'),http),null);
  assert.equal(lens.picture('requests',source).total,330019);
});

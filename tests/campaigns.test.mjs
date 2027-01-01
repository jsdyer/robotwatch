import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import requests from '../web/requests.js';
import model from '../web/campaigns.js';

const released=JSON.parse(readFileSync(new URL('../web/data/requests.json',import.meta.url)));
const present=requests.read({...released,days:released.days.filter(d=>d.day<='2026-12-30'),through:'2026-12-30'});
const data=model.index(present);

test('sweep highlights remain part of the pair total and never count as additional requests',()=>{
  const view=model.filter(data),leader=view.matches[0];
  assert.equal(leader.id,'PerplexityBot|importtrail');
  assert.equal(leader.requests,2482);
  assert.equal(leader.partial,1);
  assert.equal(leader.sampled,true);
  assert.deepEqual(leader.sweeps.map(r=>[r.day,r.run.requests,r.run.minutes,r.run.distinct]),[
    ['2026-12-30',248,3,161],['2026-12-29',392,4,253],['2026-12-27',265,3,172]]);
  assert.equal(leader.rows.length,6);
  assert.equal(model.filter(data,{rank:'volume'}).matches[0].id,'GPTBot|ix-ledger');
  assert.equal(model.filter(data,{rank:'repeat'}).matches[0].rows.length,6);
});

test('match the selected crawler and tool together, never infer one from another on the same day',()=>{
  const view=model.filter(data,{tool:'importtrail',family:'PerplexityBot'});
  assert.deepEqual(view.matches.map(r=>r.id),['PerplexityBot|importtrail']);
  assert.deepEqual(model.filter(data,{query:'PERpleXity trail IMport'}).matches,view.matches);
  assert.equal(model.filter(data,{query:'obviously absent'}).matches.length,0);
  const csv=model.csv(view).trim().split('\r\n');
  assert.equal(csv.length,7);
  assert.equal(csv[1],'2026-12-30,PerplexityBot,importtrail,400,false,true,false,true,248,3,161');
  assert.equal(csv[3],'2026-12-28,PerplexityBot,importtrail,130,false,true,false,true,,,');
  assert.equal(csv[6],'2026-12-25,PerplexityBot,importtrail,671,true,true,true,true,,,');
});

test('new tools, absent dates, unpublished pairs and absent sweep reports stay distinct across week boundaries',()=>{
  const extra={family:'NewBot',requests:22,tools:[{tool:'extra-2',requests:22}],large:null,missing:null};
  const day=(day,bots)=>({day,partial:false,sampled:false,bots});
  const testData=model.index(requests.read({start:'2026-12-25',through:'2027-01-02',names:{'extra-2':'Café test'},
    days:[day('2026-12-25',[extra]),day('2027-01-01',[]),day('2027-01-02',[extra])]}));
  const view=model.filter(testData,{query:'cafe'}),pair=view.matches[0];
  assert.equal(pair.requests,44);
  assert.equal(pair.rows.length,2);
  assert.equal(pair.sweeps.length,0);
  assert.equal(pair.reviewed,0);
  assert.equal(model.filter(testData,{period:7}).matches[0].requests,22);
  const now=model.week(testData,view,pair,0),before=model.week(testData,view,pair,1);
  assert.equal(now.cells.length,7);
  assert.deepEqual(before.cells.map(c=>c.day),['2026-12-25','2026-12-26']);
  assert.equal(before.earlier,false);
  assert.equal(now.later,false);
  assert.match(model.describe(now.cells[4]),/No HTTP report/);
  assert.match(model.describe(now.cells[5]),/No published count/);
  assert.match(model.describe(now.cells[6]),/No sweep report/);
  assert.throws(()=>model.index({...present,rows:[...present.rows,...present.rows]}),/Duplicate/);
});

test('pattern recurrence uses its own coverage and never joins on names or tools',()=>{
  const p=model.pathWeek(data,'env_files',0);
  assert.equal(p.dates,4);
  assert.deepEqual(p.cells.map(c=>c.value),[null,463,84,null,86,529]);
  assert.equal(p.cells[0].covered,0);
  assert.equal(p.cells[3].covered,288);
  assert.equal(p.cells[5].sampled,true);
  const odd={first:'2026-12-29',last:'2026-12-30',days:new Map([['2026-12-29',
    {probes:{sampled:false,coverage:[[0,36],[40,80]],groups:[{kind:'env_files',matches:73}]}}]])};
  const missing=model.pathWeek(odd,'env_files',0);
  assert.equal(missing.cells[0].covered,76);
  assert.equal(missing.cells[1].value,null);
  assert.equal(missing.dates,1);
});

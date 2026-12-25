import test from 'node:test';
import assert from 'node:assert/strict';
import guide from '../web/field-guide.js';
import model from '../web/requests.js';
const bot={family:'GPTBot',requests:100,large:null,missing:null,tools:[],bytes:15000};
const own={...bot,family:'CoolCode checks',requests:50,bytes:41000};
const source={start:'2026-12-25',through:'2027-01-11',names:{},days:[
  {day:'2027-01-11',partial:false,sampled:true,bots:[bot,own,{...bot,family:'Googlebot',bytes:0}],
    checks:[{job:'Render checks',requests:40,bytes:41000}],checksPartial:true},
  {day:'2026-12-25',partial:true,sampled:false,bots:[bot,own]},
  {day:'2027-01-10',partial:false,sampled:false,bots:[{...bot,bytes:undefined},own]},
  {day:'2027-01-08',partial:false,sampled:false,bots:[]}
]};
test('A missing day, an ineligible name, zero bytes and an older record with no sizes are distinct',()=>{
  const http=model.read(source),index=guide.index(http);
  const recent=guide.history(index,'Googlebot');
  assert.equal(recent.length,14);
  assert.deepEqual(recent.at(-1).other,{requests:100,bytes:0});
  assert.equal(recent.at(-1).packet.checksPartial,true);
  assert.equal(recent.at(-1).packet.checks[0].bytes,41000);
  assert.equal(recent.at(-2).other,null);
  assert.equal(recent.at(-3).packet,undefined);
  assert.equal(recent.at(-4).checks,null);
  assert.equal(recent.at(-4).packet.partial,false);
  const all=guide.history(index,guide.others);
  assert.deepEqual(all.at(-1).other,{requests:200,bytes:15000});
  assert.deepEqual(all.at(-2).other,{requests:100,bytes:null});
  const earlier=guide.history(index,'GPTBot',14);
  assert.equal(earlier.length,4);
  assert.equal(earlier[0].packet.partial,true);
  assert.equal(earlier[0].day,'2026-12-25');
  assert.equal(earlier.at(-1).day,'2026-12-28');
  assert.match(model.csv(model.select(http)),/2027-01-11,GPTBot,100,,,false,true,,15000/);
  assert.match(model.csv(model.select(http)),/2027-01-10,GPTBot,100,,,false,false,,\r/);
});
test('Malformed volumes and small check remainders are rejected',()=>{
  for(const invalid of [{job:'x',requests:41,bytes:10},{job:'x',requests:50,bytes:41001},
     {job:'x',requests:50,bytes:40999},{job:'x',requests:9,bytes:3}]){
    const data=structuredClone(source);
    data.days[0].checks=[invalid];
    assert.throws(()=>model.read(data));
  }
  const data=structuredClone(source);
  data.days[0].bots[1].bytes=-10;
  assert.throws(()=>model.read(data));
});
test('Radar publication and first and latest exact HTTP dates are independent',()=>{
  const index=guide.index(model.read(source));
  const asOf='2027-01-12';
  const entry={name:'GPTBot',operator:'OpenAI',category:'AI_CRAWLER',first:'2026-12-25',changed:asOf};
  const data={asOf,total:3,entries:[entry,{...entry,name:'GPT',changed:entry.first},
    {...entry,name:'NewBot',operator:'Another',category:'SEARCH_ENGINE_CRAWLER'}]};
  const {items}=guide.directory(index,data);
  assert.equal(items[0].firstHere,'2026-12-25');
  assert.equal(items[0].lastHere,'2027-01-11');
  assert.equal(items[0].days,3);
  assert.equal(items[0].peak.day,'2026-12-25');
  assert.equal(guide.match(items,'GPT','all').length,2);
  assert.equal(guide.match(items,'openai','published').length,1);
  assert.equal(guide.match(items,'','changed').length,2);
  assert.equal(guide.match(items,'search','Search engine crawler')[0].name,'NewBot');
  assert.equal(guide.match(items,'','all').find(r=>r.name==='GPT').days,0);
  assert.throws(()=>guide.directory(index,{...data,asOf:'2026-12-26'}));
});
test('Conditional responses still count as requests',()=>{
  assert.deepEqual(guide.simulate(0).checks,{requests:100,bytes:100000000});
  assert.deepEqual(guide.simulate(100).checks,{requests:100,bytes:100000});
  assert.throws(()=>guide.simulate(101));
});
test('Public workflow evidence supports the Christmas projection independently of HTTP reports',async()=>{
  const {readFile}=await import('node:fs/promises');
  const study=JSON.parse(await readFile(new URL('../web/data/monitor-study.json',import.meta.url)));
  assert.equal(study.runs.length,19);
  assert.equal(new Set(study.runs.map(r=>r.run)).size,19);
  assert.equal(study.runs.filter(r=>r.observedFull).length,17);
  assert.equal(study.runs.filter(r=>r.replayFull).length,4);
  for(const r of study.runs){
    assert.ok(r.start>=study.from&&r.start<study.until);
    assert.equal(r.replayFull,r.trigger==='Monitoring code change');
    assert.equal(r.observedFull,r.trigger!=='GitHub schedule');
    assert.match(r.report,/^https:\/\/github\.com\/jsdyer\/jsdyer\.github\.io\/blob\/[0-9a-f]{40}\/collector-outcomes\.json$/);
  }
});

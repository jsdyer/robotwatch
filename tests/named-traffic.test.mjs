import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {caseArchive} from '../web/http-case-model.mjs';
import crawlers from '../web/crawlers.js';
import {operator,catalogue,busiest,interval} from '../web/named-traffic.js';

const packet=JSON.parse(readFileSync(new URL('../web/data/http-cases.json',import.meta.url)));
// Pin the public examples independently of later archive additions.
const cases=caseArchive({...packet,cases:packet.cases.filter(r=>r.day<='2026-12-30')},Date.parse('2027-01-01T00:00Z'));
const index=catalogue(cases,crawlers.groups);
test('only exact published names get an organization label',()=>{
  for(const [name,company] of [['ShapBot','Parallel'],['meta-webindexer','Meta'],['GPTBot','OpenAI']])
    assert.equal(index.get(name).company,company);
  for(const name of ['Other crawler','GPTBot impostor','Meta','script'])
    assert.equal(operator(name,crawlers.groups),null);
});
test('each chart uses one dated HTTP case without attributing missing addresses to a probe',()=>{
  const row=index.get('ShapBot').rows[0];
  assert.equal(row.day,'2026-12-30');
  assert.equal(row.requests,66448);
  assert.equal(row.missing,17331);
  assert.equal(index.get('GPTBot').rows[0].top.requests,8345);
  assert.deepEqual(index.get('meta-webindexer').rows.map(r=>r.requests),[27319,27328]);
  assert.equal(interval(row.bins,busiest(row.bins)),'08:00–08:15 UTC · 17,604 requests');
});
test('withheld intervals, true zeroes, unavailable days and tied peaks remain distinct',()=>{
  const bins=Array(96).fill(0);
  bins[0]=null;
  assert.equal(busiest(null),null);
  assert.equal(busiest(Array(96).fill(null)),null);
  assert.equal(busiest(bins),1);
  assert.equal(interval(bins,0),'00:00–00:15 UTC · Count withheld');
  assert.equal(interval(bins,95),'23:45–24:00 UTC · 0 requests');
});

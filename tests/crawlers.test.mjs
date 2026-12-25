import test from 'node:test';
import assert from 'node:assert/strict';
import crawlers from '../web/crawlers.js';
const {read,select,csv}=crawlers;
const tool={name:'Test tool',tool:'test-tool'};
const data=read({
  bots:[
    {day:'2027-01-01',family:'OAI-SearchBot',views:50,network:{match:30,outside:10},tools:[tool]},
    {day:'2027-01-01',family:'GPTBot',views:15,tools:[tool]},
    {day:'2027-01-02',family:'Googlebot',views:60,network:{match:60,outside:0}},
    {day:'2027-01-08',family:'GPTBot',views:20,network:{match:0,outside:20}},
    {day:'2027-01-08',family:'OAI-SearchBot',views:40,tools:[tool]},
    {day:'2027-01-08',family:'OAI-AdsBot',views:10},
    {day:'2027-01-08',family:'Amzn-SearchBot',views:10},
    {day:'2027-01-08',family:'Amzn-User',views:10}
  ],
  coverage:[{day:'2027-01-09',minutes:1440}]
});
test('include quiet days and count a tool only once per published UTC day',()=>{
  const v=select(data,'OpenAI');
  assert.deepEqual(v.total,{views:135,match:30,outside:30,checked:60,missing:75,days:2});
  assert.equal(v.daily.length,2);
  assert.equal(v.daily[1].views,65);
  assert.deepEqual(v.tools,[{...tool,latest:'2027-01-08',days:2,families:['GPTBot','OAI-SearchBot']}]);
  assert.equal(select(data,'Amazon').total.views,20);
  assert.equal(select(data,'Google').total.views,60);
  assert.equal(select(data,'ChatGPT-User').rows.length,0);
});
test('last seven days are calendar days and single-day selections can have no published reading',()=>{
  const v=select(data,'OAI-SearchBot','7');
  assert.equal(v.first,'2027-01-03');
  assert.equal(v.total.views,40);
  assert.equal(v.total.checked,0);
  assert.equal(v.tools.length,1);
  assert.equal(select(data,'all','2027-01-09').rows.length,0);
  assert.equal(select(data,'OpenAI','2027-01-01').total.checked,40);
  assert.equal(select(read({bots:[],coverage:[]}),'all','30').rows.length,0);
});
test('historical burst dates do not offer daily filters before collection',()=>{
  const historical={day:'2026-12-23',minutes:1440};
  const before=read({bots:[],coverage:[historical]});
  assert.deepEqual(before.dates,[]);
  const group=select(before,'Google','7');
  assert.equal(group.waiting,true);
  assert.deepEqual(group.names,['Googlebot','Other Google']);
  assert.equal(group.rows.length,0);
  assert.equal(crawlers.firstRelease,'2026-12-26');
  const quiet=read({bots:[],coverage:[historical,{day:'2026-12-24',minutes:1440}]});
  assert.deepEqual(quiet.dates,['2026-12-24']);
  assert.equal(select(quiet,'Google').waiting,false);
  assert.equal(select(quiet,'Google').beforeChecks,true);
  assert.equal(select(data,'OpenAI').beforeChecks,false);
  assert.deepEqual(select(data,'GPTBot').names,[]);
});
test('CSV preserves absent checks as blanks and only emits safe public labels and tool IDs',()=>{
  const unsafe=read({bots:[
    {day:'2027-02-01',family:'=1+1',views:200},
    {day:'2027-02-01',family:'Low',views:9},
    {day:'2027-02-01',family:'GPTBot',views:15,network:{match:14,outside:1},tools:[{name:'a',tool:'../x'}]},
    {day:'2027-02-01',family:'Googlebot',views:20,network:{match:12,outside:0}}
  ],coverage:[]});
  assert.equal(select(unsafe).total.checked,0);
  assert.equal(select(unsafe).rows.length,2);
  assert.equal(select(unsafe).tools.length,0);
  assert.doesNotMatch(csv(select(unsafe)),/1\+1|\.\.\/x/);
  assert.match(csv(select(data,'OpenAI')),/2027-01-01,GPTBot,15,,,15,test-tool/);
  assert.match(csv(select(data,'OpenAI')),/2027-01-08,GPTBot,20,0,20,0,/);
});

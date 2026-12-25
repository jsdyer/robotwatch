import test from 'node:test';
import assert from 'node:assert/strict';
import model from '../web/requests.js';

const {read,select,csv}=model;
const first={start:'2026-12-25',through:null,days:[],names:{}};
const visible={family:'GPTBot',requests:60,large:null,missing:null,tools:[{tool:'new-tool',requests:20}]};
const source={...first,through:'2027-01-02',names:{'new-tool':'New Tool'},days:[
  {day:'2026-12-25',partial:true,sampled:false,bots:[visible]},
  {day:'2026-12-28',partial:false,sampled:false,bots:[]},
  {day:'2027-01-02',partial:false,sampled:true,bots:[{...visible,large:20},
    {family:'Googlebot',requests:100,tools:[],large:null,missing:70}]},
]};
test('No released counts and unpublished days differ from zero requests',()=>{
  assert.equal(read(first).release,'2026-12-27');
  const zero=structuredClone(source);
  zero.days[0].bots[0].missing=0;
  const view=select(read(zero),[],'2026-12-25');
  assert.equal(view.missing,0);
  assert.equal(view.large,null);
  assert.match(csv(view),/60,,0,true,false/);
  const data=read(source);
  const empty=select(data,[],'2026-12-28');
  assert.equal(empty.daily[0].requests,undefined);
  assert.equal(empty.gaps,0);
  assert.equal(select(data,[],'2026-12-27').gaps,1);
});
test('Published file breakdowns, date gaps and incomplete days survive filtering',()=>{
  const data=read(source);
  const view=select(data);
  assert.equal(view.partial,1);
  assert.equal(view.sampled,true);
  assert.equal(view.gaps,6);
  assert.equal(view.total,220);
  assert.equal(view.large,20);
  assert.equal(view.missing,70);
  assert.equal(view.peak.family,'Googlebot');
  assert.equal(view.tools[0].requests,40);
  assert.equal(view.tools[0].days,2);
  const week=select(data,['GPTBot'],'7');
  assert.equal(week.total,60);
  assert.equal(week.gaps,5);
  assert.equal(week.partial,0);
  assert.equal(week.tools[0].requests,20);
  assert.equal(select(data,['Googlebot']).large,null);
  assert.match(csv(view),/2026-12-25,GPTBot,60,,,true,false,new-tool 20/);
  assert.doesNotMatch(csv(week),/Googlebot|2026-12-25/);
});
test('Reject unpublishable counts, path injection and unexpected name strings',()=>{
  for(const invalid of [{requests:4},{family:'javascript:alert(1)'},{tools:[{tool:'../tool',requests:22}]},{large:3},{large:100}]){
    const changed=structuredClone(source);
    Object.assign(changed.days[0].bots[0],invalid);
    assert.throws(()=>read(changed));
  }
});

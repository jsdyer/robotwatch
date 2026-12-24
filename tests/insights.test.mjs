import test from 'node:test';
import assert from 'node:assert/strict';
import insights from '../web/insights.js';
const {robotWatchClue,robotWatchAgents}=insights;

test('a minute can beat five only on the same tool, in a different dated case',()=>{
  const a={tool:'sample',name:'Sample',day:'2027-03-02',peak1:149,peak:281,views:317,bins:{}};
  const b={...a,peak1:52,peak:132};
  const c={...b,day:'2027-03-01'};
  const d={...c,tool:'other'};
  assert.equal(robotWatchClue(a,[a,b,d]).peer,undefined);
  const result=robotWatchClue(a,[a,b,c,d]);
  assert.equal(result.peer,c);
  assert.match(result.fact,/149 views.*132 views/);
  assert.equal(robotWatchClue(c,[a,b,c,d]).peer,a);
  assert.equal(robotWatchClue({...a,peak1:132},[c,d]).peer,undefined);
});

test('missing adjacent blocks never count as zeroes',()=>{
  const a={peak1:74,peak:182,views:580,bins:{0:182},duration:17};
  assert.match(robotWatchClue(a,[a]).fact,/398 views.*68.6%/);
  assert.match(robotWatchClue({...a,bins:{'-1':18}},[a]).fact,/about 10 times/);
});

test('agent shares require complete cases and protect both screening groups',()=>{
  const r={kind:'direct', checked:150,views:150,flags:100,
    agents:[{family:'Chrome',views:35},{family:'WebDriver',views:90}]};
  assert.deepEqual(robotWatchAgents(r),{rows:[
    {family:'WebDriver',views:90,signal:true},{family:'Chrome',views:35,signal:false}
  ],hidden:25});
  for(const update of [{agents:undefined},{checked:145},{kind:'context'},{flags:99},{flags:110},
    {agents:[{family:'Chrome',views:8}]},{agents:[r.agents[0],r.agents[0]]}]){
    assert.equal(robotWatchAgents({...r,...update}),null);
  }
});

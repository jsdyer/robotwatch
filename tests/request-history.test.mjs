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
function observed(){
  const copy=structuredClone(source);
  const events=(events,kinds=[])=>({partial:false,sampled:true,events,kinds});
  Object.assign(copy.days[1],{
    firewall:events(0),responses:events(null),
    verification:{partial:true,sampled:false,byAgent:[],categories:[{category:'AI Crawler',requests:40}]}
  });
  Object.assign(copy.days[2],{
    firewall:events(70,[{kind:'Browser Integrity Check',events:50}]),
    responses:events(80,[{kind:'server',events:80}]),
    verification:{partial:false,sampled:true,categories:[
      {category:'AI Crawler',requests:40},{category:'Search Engine Crawler',requests:100},
      {category:'Unclassified',requests:1100}],
    byAgent:[{family:'Googlebot',category:'Search Engine Crawler',requests:80},
      {family:'No recognised name',category:'Search Engine Crawler',requests:20},
      {family:'GPTBot',category:'AI Crawler',requests:40},
      {family:'Googlebot',category:'Unclassified',requests:20}]}
  });
  return copy;
}
test('Verified categories respect name filters. Site errors and security events follow only dates',()=>{
  const data=read(observed());
  const all=select(data);
  assert.equal(all.total,220);
  assert.equal(all.verification.total,180);
  assert.equal(all.verification.unclassified,1100);
  assert.equal(all.verification.partial,1);
  assert.equal(all.verification.sampled,true);
  assert.equal(all.firewall.total,70);
  assert.equal(all.responses.withheld,1);
  assert.equal(all.responses.total,80);
  assert.equal(all.peakCategory.unclassified,20);
  assert.deepEqual(all.peakCategory.items, [['Search Engine Crawler',80]]);
  const subset=select(data,['GPTBot']);
  assert.equal(subset.verification.total,40);
  assert.equal(subset.verification.unclassified,null);
  assert.deepEqual(subset.firewall,all.firewall);
  assert.deepEqual(subset.responses,all.responses);
  const unnamed=select(data,['No recognised name']);
  assert.ok(data.labels.includes('No recognised name'));
  assert.equal(unnamed.total,null);
  assert.equal(unnamed.verification.total,20);
  const blank=select(data,[],'2026-12-28');
  assert.equal(blank.total,null);
  assert.equal(blank.verification.total,40);
  assert.equal(blank.firewall.total,0);
  assert.equal(blank.responses.total,null);
  assert.equal(blank.responses.days,1);
  assert.equal(select(data,[],'2026-12-25').responses.days,0);
});
test('Reject unsafe categories, event groups and counts',()=>{
  for(const [section,property,bad] of [
    ['verification','categories',[{category:'AI Search',requests:9}]],
    ['verification','byAgent',[{family:'x/y',category:'AI Search',requests:12}]],
    ['responses','events',85],['firewall','events',1],['responses','kinds',[{kind:'<script>',events:80}]]]){
    const copy=observed();
    copy.days[2][section][property]=bad;
    assert.throws(()=>read(copy));
  }
});

test('a crawler can increase direct HTML visits and requests without adding an open',()=>{
  assert.deepEqual(model.example(0),{requests:5,visits:1,opens:1});
  assert.deepEqual(model.example(1200),{requests:1205,visits:1201,opens:1});
  assert.throws(()=>model.example(-1));
});

test('published names explain only a matching sealed day, independently of browser reports',()=>{
  const http=read(source),day='2026-12-25';
  const c={sampled:false,requests:1000,named:60,views:130,opens:20,flagged:100};
  const record={day,minutes:1440,comparison:c};
  const [row]=model.comparisons([record],http);
  assert.equal(row.lead.name,'GPTBot');
  assert.equal(row.tool.name,'New Tool');
  assert.equal(model.comparisons([record],null)[0].lead,null);
  assert.equal(model.comparisons([{...record,comparison:{...c,named:70}}],http)[0].lead,null);
  for(const partial of [{day,minutes:1440},{...record,minutes:300},
    ...[{named:999},{flagged:101},{views:3},{opens:6},{sampled:1}].map(p=>({...record,comparison:{...c,...p}}))])
    assert.deepEqual(model.comparisons([partial],http),[]);
});

test('crawler runs follow name and UTC filters and are never added to request totals',()=>{
  const s=structuredClone(source);
  const d=s.days[0];
  d.bots[0].requests=250;
  d.bots[0].tools[0].requests=225;
  const run={family:'GPTBot',tool:'new-tool',minutes:4,requests:200,distinct:155,ordered:false};
  d.trails={sampled:true,partial:true,runs:[run]};
  const data=read(s);
  const all=select(data);
  assert.equal(all.runDays,1);assert.equal(all.runPartial,1);
  assert.equal(all.runSampled,true);
  assert.equal(all.runs[0].name,'New Tool');
  assert.equal(all.total,410);
  assert.equal(select(data,['Googlebot']).runs.length,0);
  assert.equal(select(data,[],'7').runDays,0);
  assert.equal(select(data,['GPTBot'],d.day).runs.length,1);
  for(const bad of [{requests:220},{minutes:30},{ordered:true},{tool:'elsewhere'},{distinct:99},{distinct:199}]){
    d.trails.runs=[{...run,...bad}];assert.throws(()=>read(s));
  }
});

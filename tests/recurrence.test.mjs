import test from 'node:test';
import assert from 'node:assert/strict';
import {calendar,explain,index} from '../web/recurrence-model.mjs';

const day=(day,signals=[])=>({day,sampled:true,partial:false,signals});
const pair={kind:'split',family:'Googlebot',other:'Bingbot',volume:255,metric:60,tool:'planetpapers'};
const packet={version:1,cases:[],days:[day('2027-01-10'),day('2027-01-08',[pair])]};
const now=Date.parse('2027-01-12Z');

test('keep missing dates, unmatched selections and paired signals distinct',()=>{
  const data=index(packet,now);
  const dates=calendar(data,'2027-01-10','split','Bingbot');
  assert.deepEqual(data.names,['Bingbot','Googlebot']);
  assert.deepEqual(dates.map(d=>d.matches?.length),[1,undefined,0]);
  assert.deepEqual(calendar(data,'2027-01-08','rhythm','')[0].matches,[]);
  assert.match(explain(pair)[1],/higher for Googlebot by 60/);
  assert.match(explain({...pair,metric:100})[1],/100 percentage points/);
});
test('hold current dates, duplicate signals, unknown tools and unsafe names',()=>{
  assert.throws(()=>index(packet,now-1));
  for(const signals of [[pair,pair],[{...pair,other:'<tag>'}],[{...pair,tool:'unlisted'}]]){
    assert.throws(()=>index({...packet,days:[day('2027-01-08',signals)]},now));
  }
});
test('sitewide signals use minutes or requests and filter by either name in a pair',()=>{
  const active={kind:'continuous',family:'SemrushBot',other:null,volume:1170,metric:1180,tool:null};
  const pauses={...active,kind:'pauses',volume:65,metric:62};
  const files={...active,kind:'render',family:'Baiduspider',other:'Baiduspider-render',volume:67,metric:80};
  const series=(...signals)=>index({...packet,days:[day('2027-01-09',signals)]},now);
  const data=series(pauses,active,files);
  assert.deepEqual(calendar(data,'2027-01-09','render',files.other)[0].matches,[files]);
  assert.deepEqual(calendar(data,'2027-01-09','pauses',active.family)[0].matches,[pauses]);
  assert.match(explain(active)[1],/minutes with requests · 10 without/);
  assert.match(explain(pauses)[1],/First gap 65 min · Second gap 62 min · 3 min difference/);
  assert.match(explain(files)[1],/67 combined requests .* 80 to under 90 percentage points/);
  for(const bad of [{...active,metric:1200},{...active,volume:1181},{...active,tool:'planetpapers'},
    {...pauses,volume:68},{...pauses,metric:44},{...files,metric:78},{...files,other:'Googlebot'},
    {...files,volume:39},{...files,family:files.other}]){
    assert.throws(()=>series(bad));
  }
});

test('sequence rules explain units and exclude dates before automatic monitoring',()=>{
  const signal=(kind,volume,metric)=>({kind,volume,metric,tool:null,other:null,family:'Googlebot'});
  const tests=[
    [signal('backoff',112,979),/16 min 19 s/,[{metric:899},{metric:21601},{volume:19}]],
    [signal('batches',240,4),/60 per burst/,[{metric:2},{volume:159}]],
    [signal('cutoff',120,3),/3 passes/,[{metric:1},{volume:59}]],
    [signal('redirect',99,80),/80 to under 90%/,[{metric:91},{metric:70},{volume:49}]]
  ];
  const series=(date,signals)=>index({...packet,days:[day('2026-12-26'),day(date,signals)]},now);
  for(const [item,pattern,invalid] of tests){
    assert.match(explain(item)[1],pattern);
    const dates=calendar(series('2026-12-27',[item]),'2026-12-27',item.kind,'');
    assert.equal(dates[0].early,true);
    assert.equal(dates[0].matches,undefined);
    assert.deepEqual(dates[1].matches,[item]);
    assert.throws(()=>index({...packet,days:[day('2026-12-26',[item])]},now));
    for(const bad of [...invalid,{other:'Other'},{tool:'planetpapers'}])
      assert.throws(()=>series('2026-12-27',[{...item,...bad}]));
  }
  assert.match(explain(signal('redirect',99,100))[1],/100% with/);
});
test('outside, focus, clock and self use separate units and a December 28 start',()=>{
  const hit=(kind,family,tool,volume,metric)=>({kind,family,tool,volume,metric,other:null});
  const examples=[
    [hit('outside','MirendilBot','lakeprofiles',100,50),/100 of 192 records/,
      [{metric:40},{volume:99},{volume:193},{tool:'planetpapers'},{family:'Unreviewed'}]],
    [hit('focus','GPTBot','new-id',1300,90),/1,300 requests to this tool/,
      [{volume:999},{tool:null},{tool:'../foo'},{tool:'a'.repeat(81)},{metric:85},{family:'SeltzSitemapFetcher'}]],
    [hit('clock','SeltzSitemapFetcher',null,3,180),/3 consecutive passes/,
      [{volume:2},{metric:4},{metric:721},{tool:'lakeprofiles'},{family:'CoolCode checks'}]],
    [hit('self','CoolCode checks',null,10000,40),/40% to under 50%/,
      [{volume:9999},{metric:39},{metric:110},{metric:45},{family:'GPTBot'},{tool:'ix-ledger'}]]
  ];
  const series=(item,date='2026-12-28')=>index({...packet,days:[day('2026-12-27'),day(date,[item])]},now);
  for(const [item,label,invalid] of examples){
    assert.match(explain(item)[1],label);
    const days=calendar(series(item),'2026-12-28',item.kind,item.family);
    assert.equal(days[0].early,true);
    assert.deepEqual(days[1].matches,[item]);
    assert.throws(()=>index({...packet,days:[day('2026-12-27',[item])]},now));
    for(const change of [...invalid,{other:'GPTBot'},{metric:2.5}])
      assert.throws(()=>series({...item,...change}));
  }
  assert.match(explain(examples[1][0])[0],/new-id$/);
});

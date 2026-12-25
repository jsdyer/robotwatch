import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {band,health,detect,snapshot,botRows} from '../worker/collector.mjs';
import feed from '../worker/feed.mjs';
function db(sql){
 const conn=new DatabaseSync(':memory:');
 conn.exec(sql);
 return {conn,prepare(sql){
  const p=conn.prepare(sql.replace(/\?([12])/g,':p$1'));
  let params=[];
  return {bind(...a){params=sql.includes('?1')?[{p1:a[0],p2:a[1]}]:a;return this},
   first(){return p.get(...params)},all(){return {results:p.all(...params)}},run(){return p.run(...params)}};
 }};
}
const schema=readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8');
const series=xs=>xs.map(([t,v])=>({t,v,m:v,f:v}));
test('rolling peaks merge without counting overlapping views again',()=>{
 const found=detect(series([[0,32],[4,68],[5,70],[6,34],[12,99],[15,16]]));
 assert.deepEqual(found,[{lo:0,hi:3,peak:172,anchor:2},{lo:4,hi:5,peak:115,anchor:11}]);
 assert.equal(detect(series([[0,99],[5,99]])).length,0);
 assert.throws(()=>detect([{t:0,v:99,m:55,f:80}]));
});
test('approximate address bands require full coverage and a substantial group',()=>{
 const maps=[{measured:120,bits:JSON.stringify({w0:4294967295,b234:31})}];
 assert.equal(band(maps,120),'25–49');
 assert.equal(band(maps,121),null);
 assert.equal(band([{measured:120,bits:'{"w0":2}'}],120),null);
 assert.equal(health([]),null);
 assert.deepEqual(health([{status:200,ms:127},{status:200,ms:2077},{status:500,ms:1}]),{medianMs:1100,samples:3,slow:1,failures:1});
 assert.deepEqual(botRows('x',[{family:'unknown',views:100},{family:'Bingbot',views:9},{family:'Googlebot',views:10}]),[{day:'x',family:'Googlebot',views:10}]);
});
test('aggregation excludes unlisted tools, small bins, maps and caller details',async()=>{
 const REPORTS=db(`CREATE TABLE count_minutes(tool,minute,total,type);
 CREATE TABLE screened_minutes(tool,minute,measured,total);
 CREATE TABLE reach_minutes(minute,tool,measured,a,b,c);
 CREATE TABLE bot_days(day,family,views)`);
 const ARCHIVE=db(schema),now=30000000;
 for(const [tool,k,n] of [['shown',0,4],['shown',1,47],['shown',3,53],['shown',4,51],['hidden',1,600],['robotwatch',1,400]]){
  REPORTS.conn.prepare("INSERT INTO count_minutes VALUES(?,?,?,'pageview')").run(tool,now+k,n);
  REPORTS.conn.prepare('INSERT INTO screened_minutes VALUES(?,?,?,?)').run(tool,now+k,n,k===1?1:0);
 }
 const data=await snapshot({REPORTS,ARCHIVE},now,now+60,new Map([['shown','New tool'],['robotwatch','Robot Watch']]));
 assert.equal(data.cases.length,1);
 const [row]=data.cases;
 assert.equal(row.views,155);assert.equal(row.across,155);assert.equal(row.flags,null);
 assert.equal(row.reach,null);assert.equal(row.checked,null);assert.equal(row.peak,155);
 assert.deepEqual(row.bins,{'0':155});
 assert.ok(!/hidden|bits|minute":/.test(JSON.stringify(data)));
});

function userAgents(){
 const REPORTS=db(`CREATE TABLE count_minutes(tool,minute,total,type);
 CREATE TABLE screened_minutes(tool,minute,measured,total);
 CREATE TABLE reach_minutes(minute,tool,measured,a,b,c);
 CREATE TABLE bot_days(day,family,views);
 CREATE TABLE detail_minutes(minute,tool,asn,browser,reason,nav,views,
    PRIMARY KEY(minute,tool,asn,browser,reason,nav)) WITHOUT ROWID`);
 const ARCHIVE=db(schema),start=Date.parse('2026-12-27T12:00Z')/60000;
 function count(t,n,clear,measured=n){
  REPORTS.conn.prepare("INSERT INTO count_minutes VALUES('shown',?,?,'pageview')").run(start+t,n);
  REPORTS.conn.prepare("INSERT INTO screened_minutes VALUES('shown',?,?,?)").run(start+t,measured,clear);
 }
 function info(t,reason,browser,views,tool='shown',asn=60001){
  REPORTS.conn.prepare("INSERT INTO detail_minutes VALUES(?,?,?,?,?,'reload',?)").run(start+t,tool,asn,browser,reason,views);
 }
 function daily(family,n){
  REPORTS.conn.prepare("INSERT INTO bot_days VALUES('2026-12-27',?,?)").run(family,n);
 }
 function checks(rows){
  REPORTS.conn.exec('CREATE TABLE crawler_minutes(minute,tool,family,status,views)');
  const insert=REPORTS.conn.prepare("INSERT INTO crawler_minutes VALUES(?,?,?,?,?)");
  for(const [t,status,views,family='Googlebot',tool='shown'] of rows)insert.run(start+t,tool,family,status,views);
 }
 return {count,info,daily,checks,read:()=>snapshot({REPORTS,ARCHIVE},start,start+60,new Map([['shown','Shown']]))};
}
test('network checks reconcile by case, minute and family after privacy suppression',async()=>{
 const {count,info,checks,daily,read}=userAgents();
 count(0,70,0);count(2,50,0);count(12,100,0);
 info(0,'Verified bot · Googlebot','Chrome',20);info(0,'Googlebot','Other',20);
 info(0,'Bingbot','Other',30);info(2,'Googlebot','Other',20);info(2,'Bingbot','Other',30);
 info(12,'Googlebot','Other',100);
 checks([[2,'match',20],[2,'outside',30,'Bingbot'],[0,'outside',10],[0,'match',30],[0,'outside',30,'Bingbot'],
   [0,'match',999,'Googlebot','hidden'],[8,'match',30],[12,'match',100]]);
 const before=await read();
 assert.deepEqual(before.cases.map(c=>c.agents),[
   [{family:'Bingbot',views:60,network:{match:0,outside:60}},{family:'Googlebot',views:60,network:{match:50,outside:10}}],
   [{family:'Googlebot',views:100,network:{match:100,outside:0}}]
 ]);
 daily('Googlebot',161);
 const after=await read();
 assert.deepEqual(after.cases[0].agents,[before.cases[0].agents[0]]);
 assert.doesNotMatch(JSON.stringify(after),/60001|hidden|999|Verified bot|"minute":|"status":/);
});
test('withhold the entire network split on either small side or incomplete or uncertain checks',async()=>{
 for(const rows of [[],[[0,'match',60]],[[0,'match',59],[2,'match',41]],[[0,'match',60],[1,'match',40]],
   [[0,'match',60],[2,'match',31],[2,'outside',9]],[[0,'outside',60],[2,'outside',39],[2,'match',1]],
   [[0,'match',30],[0,'match',30],[2,'match',40]],[[0,'match',60],[2,'outside',40,'Bingbot']],
   [[0,'match',60],[2,'unknown status',40]],[[0,'match',60],[2,'unsupported',40]],
   [[0,'match',60],[2,'unavailable',40]],[[0,'match',60],[2,'outside',40],[2,'match',0]]]){
  const {count,info,checks,read}=userAgents();
  count(0,60,0);count(2,40,0);
  info(0,'Googlebot','Other',60);info(2,'Googlebot','Other',40);
  checks(rows);
  assert.deepEqual((await read()).cases[0].agents,[{family:'Googlebot',views:100}],JSON.stringify(rows));
 }
});
test('a missing table or unsupported family never creates a network result',async()=>{
 const {count,info,checks,read}=userAgents();
 count(0,100,0);info(0,'Script','Other',50);info(0,'Googlebot','Other',50);
 const before=await read();
 checks([[0,'match',50,'Script']]);
 assert.deepEqual((await read()).cases,before.cases);
 assert.deepEqual(before.cases[0].agents,[{family:'Googlebot',views:50},{family:'Script',views:50}]);
});
test('an incomplete daily total blocks new splits without changing published labels',async()=>{
 const {count,info,checks,daily,read}=userAgents();
 count(0,100,0);info(0,'Googlebot','Other',100);
 checks([[0,'match',90],[0,'outside',10]]);
 daily('Googlebot',99);
 assert.deepEqual((await read()).cases[0].agents,[{family:'Googlebot',views:100}]);
});
test('eligible bursts use only their own tool and minutes, one fixed label per view',async()=>{
 const {count,info,daily,read}=userAgents();
 count(0,75,35);count(2,55,20);count(12,100,0);
 info(0,'Verified bot · Googlebot','Chrome',40);
 info(0,'clear','Chrome',30);info(0,'clear','Chrome',5,'shown',70123);
 info(2,'Googlebot','Other',20);info(2,'WebDriver','Chrome',15);info(2,'clear','Firefox',20);
 info(12,'Script','Unknown',100);
 info(0,'Script','Other',900,'elsewhere');info(10,'Bingbot','Safari',100);
 daily('WebDriver',15);
 const report=await read();
 assert.deepEqual(report.cases.map(r=>r.agents),[
  [{family:'Googlebot',views:60},{family:'Chrome',views:35},{family:'Firefox',views:20},{family:'WebDriver',views:15}],
  [{family:'Script',views:100}]
 ]);
 assert.equal(report.bots[0].family,'WebDriver');
 assert.doesNotMatch(JSON.stringify(report),/60001|70123|reload|Verified bot|Bingbot|elsewhere|"minute":/);
});
test('omit agents on incomplete, shifted, inconsistent or unexpected detail',async()=>{
 for(const rows of [[],[[0,'clear','Chrome',60]],
   [[0,'clear','Chrome',55],[1,'Googlebot','Other',5],[2,'Googlebot','Other',40]],
   [[0,'Googlebot','Other',40],[0,'clear','Chrome',20],[2,'clear','Chrome',40]],
   [[0,'clear','Chrome/100.1',60],[2,'Googlebot','Chrome',40]],
   [[0,'clear','Chrome',60],[2,'unlisted','Chrome',40]]]){
  const {count,info,read}=userAgents();
  count(0,60,60);count(2,40,0);
  for(const row of rows)info(...row);
  assert.ok(!('agents' in (await read()).cases[0]));
 }
 const {count,info,read}=userAgents();
 count(0,100,90,90);info(0,'clear','Chrome',100);
 assert.ok(!('agents' in (await read()).cases[0]));
});
test('hide small labels and protect differences against screened totals and daily families',async()=>{
 const {count,info,daily,read}=userAgents();
 count(0,150,60);
 info(0,'Googlebot','Other',70);info(0,'Script','Other',18);info(0,'WebDriver','Other',2);
 info(0,'clear','Chrome',48);info(0,'clear','Firefox',7);info(0,'clear','Safari',5);
 count(12,100,0);info(12,'Googlebot','Other',100);
 const before=await read();
 assert.deepEqual(before.cases[0].agents,[{family:'Googlebot',views:70},{family:'Chrome',views:48}]);
 daily('Googlebot',175);
 assert.deepEqual((await read()).cases.map(c=>c.agents),[[{family:'Chrome',views:48}],[{family:'Googlebot',views:100}]]);
});
test('reader returns only released records and fails closed for stale collectors',async()=>{
 const ARCHIVE=db(schema),request=new Request('https://example.org/archive.json');
 assert.equal((await feed.fetch(request,{ARCHIVE})).status,503);
 ARCHIVE.conn.exec("INSERT INTO robot_state VALUES('check',CAST(strftime('%s','now')/60 AS INTEGER)),('checkpoint','PRIVATE'); INSERT INTO robot_days VALUES('x','{}',0),('y','PRIVATE',999999999)");
 const result=await (await feed.fetch(request,{ARCHIVE})).json();
 assert.deepEqual(result.days,[{}]);
 assert.equal((await feed.fetch(new Request(request.url+'?data=1'),{ARCHIVE})).status,404);
});
import collector from '../worker/collector.mjs';
test('scheduled archive seals one day, delays publication and retries after a missing catalogue',async t=>{
 const REPORTS=db(`CREATE TABLE count_minutes(tool,minute,total,type);
 CREATE TABLE screened_minutes(tool,minute,measured,total);
 CREATE TABLE reach_minutes(minute,tool,measured,a,b,c);
 CREATE TABLE bot_days(day,family,views)`);
 const ARCHIVE=db(schema),env={ARCHIVE,REPORTS};
 let now=Date.parse('2026-12-25T01:00Z'),available=false;
 t.mock.method(Date,'now',()=>now);
 const day=Date.parse('2026-12-24T00:00Z')/60000;
 const tools=Array.from({length:100},(_,i)=>({id:'tool'+i,title:'Tool '+i,access:'browser',url:'https://coolcode.ca/tool'+i+'/'}));
 t.mock.method(globalThis,'fetch',async url=>{
  if(url==='https://coolcode.ca/')return new Response(null);
  if(!available)return new Response('private-error-body',{status:503});
  return Response.json({schema:'coolcode.catalogue.v1',count:tools.length,tools});
 });
 REPORTS.conn.prepare("INSERT INTO count_minutes VALUES('tool2',?,122,'pageview')").run(day+1250);
 const run=()=>collector.scheduled({},env);
 const read=async()=>await (await feed.fetch(new Request('https://example.org/archive.json'),env)).json();
 await assert.rejects(run(),/Archive check failed/);
 const fault=ARCHIVE.conn.prepare("SELECT value FROM robot_state WHERE key='fault'").get().value;
 assert.deepEqual(JSON.parse(fault),{minute:now/60000,step:'catalogue-503',type:'failed'});
 available=true;await run();
 assert.equal(ARCHIVE.conn.prepare("SELECT count(*) n FROM robot_days").get().n,1);
 assert.deepEqual((await read()).days,[]);
 assert.equal(ARCHIVE.conn.prepare("SELECT count(*) n FROM robot_state WHERE key='fault'").get().n,0);
 now=Date.parse('2026-12-26T01:00Z');await run();
 const released=await read();
 assert.equal(released.days.length,1);
 assert.equal(released.days[0].cases[0].id,'2026-12-24-tool2-1');
 assert.equal(released.days[0].cases[0].views,122);
});

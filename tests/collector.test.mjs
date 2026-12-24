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

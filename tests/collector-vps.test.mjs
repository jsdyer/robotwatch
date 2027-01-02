import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import collector,{snapshot} from '../worker/collector.mjs';
import feed from '../worker/feed.mjs';

const endpoint='https://vps.example.org/coolcode-intake/v1';
const archiveSchema=readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8');
const day='2027-01-01',begin=Date.parse(day+'T00:00:00Z')/60000,end=begin+1440;
const tools=Array.from({length:101},(_,i)=>({id:'t'+i,title:'Tool '+i,access:'browser',url:'https://coolcode.ca/t'+i+'/'}));
const names=new Map(tools.map(t=>[t.id,t.title]));

function db(t,schema){
 const conn=new DatabaseSync(':memory:');
 t.after(()=>conn.close());
 conn.exec(schema);
 return {conn,prepare(sql){
  const p=conn.prepare(sql);
  return {first:()=>p.get(),run:()=>p.run(),bind(...args){return {all:()=>({results:p.all(...args)}),first:()=>p.get(...args),run:()=>p.run(...args)}}};
 }};
}

function fixture(t){
 const key=randomBytes(32).toString('hex');
 const ARCHIVE=db(t,archiveSchema);
 const source=db(t,`CREATE TABLE count_minutes(tool,minute,total,type);
   CREATE TABLE traffic_screened_minutes(tool,minute,measured,total);
   CREATE TABLE traffic_open_minutes(tool,minute,total);
   CREATE TABLE reach_minutes(tool,minute,measured,a,b,c);
   CREATE TABLE detail_minutes(tool,minute,reason,browser,views);
   CREATE TABLE crawler_minutes(tool,minute,family,status,views);
   CREATE TABLE bot_days(day,family,views);
   CREATE TABLE edge_days(day,until_ms,limited,packed,published);`);
 for(let i=0;i<10;i++){
  const tool='t'+i,minute=begin+i;
  source.conn.prepare("INSERT INTO count_minutes VALUES(?,?,100,'pageview')").run(tool,minute);
  source.conn.prepare('INSERT INTO traffic_screened_minutes VALUES(?,?,100,0)').run(tool,minute);
  source.conn.prepare('INSERT INTO traffic_open_minutes VALUES(?,?,0)').run(tool,minute);
  source.conn.prepare("INSERT INTO detail_minutes VALUES(?,?,'Googlebot','Other',100)").run(tool,minute);
  source.conn.prepare("INSERT INTO crawler_minutes VALUES(?,?,'Googlebot','match',100)").run(tool,minute);
  const bits=JSON.stringify({w0:i?0:4294967295});
  source.conn.prepare('INSERT INTO reach_minutes VALUES(?,?,100,?,?,?)').run(tool,minute,bits,bits,bits);
 }
 source.conn.prepare("INSERT INTO bot_days VALUES(?,'Googlebot',1000)").run(day);
 const edge={day,from:new Date(begin*60000).toISOString(),until:new Date(end*60000).toISOString(),sampled:false,requests:5000};
 source.conn.prepare('INSERT INTO edge_days VALUES(?,?,0,?,?)').run(day,end*60000,
  gzipSync(JSON.stringify(edge)).toString('base64'),JSON.stringify({day,bots:[{requests:2500}]}));
 const local=[],batches=[],summaries=[];
 const env={ARCHIVE,REPORTING_VPS:endpoint+'#'+key,REPORTS:{prepare(sql){
  local.push(sql);
  if(!sql.includes('FROM edge_days'))throw Error('Unexpected D1 query');
  return source.prepare(sql);
 }}};
 let now=end+60;
 t.mock.method(Date,'now',()=>now*60000);
 const control={response:null};
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  if(url==='https://coolcode.ca/')return new Response(null);
  if(url==='https://coolcode.ca/api/v1/tools.json')return Response.json({schema:'coolcode.catalogue.v1',count:tools.length,tools});
  assert.equal(url,endpoint);
  assert.equal(options.method,'POST');
  assert.equal(options.redirect,'manual');
  const {body,headers}=options,time=headers['x-cc-time'];
  assert.equal(time,String(now*60000));
  assert.equal(headers['x-cc-signature'],createHmac('sha256',key).update(time+'\n'+body).digest('hex'));
  assert.equal(body.includes(key),false);
  const payload=JSON.parse(body),{v,op,items}=payload;
  assert.equal(v,1);
  if(op==='edge-summary'){
   summaries.push(payload);
   assert.deepEqual(payload,{v:1,op,day});
   if(control.summary)return control.summary();
   const row=source.conn.prepare('SELECT packed,published FROM edge_days WHERE day=? AND until_ms=? AND limited=0').get(day,end*60000);
   return Response.json({result:row??null});
  }
  assert.equal(op,'robot');
  assert.ok(items.length>=1&&items.length<=8);
  batches.push(items);
  const injected=control.response?.(items);
  if(injected)return injected;
  return Response.json({results:items.map(([sql,args])=>{
   assert.match(sql,/^(SELECT|WITH)\s/);
   if(sql.includes('FROM robot_minute_health '))assert.equal(sql,'SELECT minute FROM robot_minute_health WHERE minute>=? AND minute<? AND mask=63 ORDER BY minute');
   else assert.doesNotMatch(sql,/edge_days|robot_/);
   return {success:true,results:source.conn.prepare(sql).all(...args)};
  })});
 });
 const archive=ARCHIVE.conn;
 return {env,source,local,batches,summaries,control,archive,at:minute=>{now=minute},
  run:()=>collector.scheduled({},env),state:key=>archive.prepare('SELECT value FROM robot_state WHERE key=?').get(key)?.value};
}

test('signed VPS reads match D1 output, batch affected tools, and read the HTTP summary only from D1',async t=>{
 const {env,source,local,batches}=fixture(t);
 const direct=await snapshot({ARCHIVE:env.ARCHIVE,REPORTS:source},begin,end,names);
 const report=await snapshot(env,begin,end,names);
 assert.deepEqual(report,direct);
 assert.equal(report.cases.length,10);
 assert.deepEqual(report.cases[0].blockStatus,{});
 assert.ok(report.comparison);
 assert.ok(report.cases[0].reach);
 assert.equal(local.length,1);
 assert.match(local[0],/FROM edge_days/);
 assert.deepEqual(batches.filter(b=>b[0][0].includes('reach_minutes')).map(b=>b.length),[8,2]);
 assert.doesNotMatch(JSON.stringify(report),/w0|bits|minute":/);
});

test('VPS storage reads the same comparison by signed day only, without a REPORTS binding',async t=>{
 const {env,source,local,batches,summaries}=fixture(t);
 const direct=await snapshot({ARCHIVE:env.ARCHIVE,REPORTS:source},begin,end,names);
 env.STORAGE_MODE='vps';
 delete env.REPORTS;
 await snapshot(env,begin,end-5,names);
 assert.deepEqual(summaries,[]);
 const report=await snapshot(env,begin,end,names);
 assert.deepEqual(report,direct);
 assert.ok(report.comparison);
 assert.deepEqual(summaries,[{v:1,op:'edge-summary',day}]);
 assert.doesNotMatch(JSON.stringify(batches),/edge_days|packed|published/);
 assert.deepEqual(local,[]);
});

test('unavailable summaries never retry stale D1 or reveal private results',async t=>{
 const {env,source,control,summaries,local}=fixture(t);
 env.STORAGE_MODE='vps';
 const {packed,published}=source.conn.prepare('SELECT packed,published FROM edge_days').get();
 const warnings=[];
 t.mock.method(console,'warn',(...args)=>warnings.push(args));
 const replies=[()=>Response.json({result:null}),()=>new Response('private-error',{status:503}),
  ()=>new Response(null,{status:302}),()=>{throw Error('private-error')},()=>Response.json({results:[]}),
  ()=>Response.json({result:{packed:'invalid',published}}),
  ()=>Response.json({result:{packed,published:published.replace(day,'2026-12-31')}})];
 for(const reply of replies){
  control.summary=reply;
  const report=await snapshot(env,begin,end,names);
  assert.equal(report.comparison,undefined);
  assert.equal(report.cases.length,10);
  assert.doesNotMatch(JSON.stringify(report),/packed|published|private-error/);
 }
 assert.equal(summaries.length,replies.length);
 assert.ok(warnings.length>0);
 for(const warning of warnings)assert.deepEqual(warning,['Optional daily HTTP comparison unavailable']);
 assert.deepEqual(local,[]);
});

test('a missing edge day is retried before release without postponing a verified browser day',async t=>{
 const {env,source,archive,run,at,summaries,local}=fixture(t);
 env.STORAGE_MODE='vps';
 source.conn.exec('UPDATE edge_days SET limited=1');
 const read=()=>archive.prepare('SELECT record,release_at FROM robot_days WHERE day=?').get(day);
 await run();
 const sealed=read();
 assert.equal(sealed.release_at,end+1440);
 assert.equal(JSON.parse(sealed.record).comparison,undefined);
 source.conn.exec('UPDATE edge_days SET limited=0');
 at(end+120);
 await run();
 const completed=read();
 const {comparison,...prior}=JSON.parse(completed.record);
 assert.equal(comparison.requests,5000);
 assert.deepEqual(prior,JSON.parse(sealed.record));
 assert.equal(completed.release_at,sealed.release_at);
 at(end+180);
 await run();
 assert.deepEqual(read(),completed);
 assert.equal(summaries.length,2);
 assert.deepEqual(local,[]);
});

test('invalid storage mode or missing VPS credentials fail closed before any query to REPORTS',async t=>{
 const {env,local,batches,summaries}=fixture(t);
 for(const config of [{STORAGE_MODE:'vps',REPORTING_VPS:undefined},{STORAGE_MODE:'vps',REPORTING_VPS:'bad'},
   {STORAGE_MODE:'unknown'},{STORAGE_MODE:''}]){
  await assert.rejects(snapshot({...env,...config},begin,end,names),/Reporting unavailable/);
 }
 assert.deepEqual(local,[]);
 assert.deepEqual(batches,[]);
 assert.deepEqual(summaries,[]);
});

test('one closed-day health read labels only complete five-minute blocks without disclosing low counts',async t=>{
 const {env,source,batches,local}=fixture(t);
 source.conn.exec('CREATE TABLE robot_minute_health(minute INTEGER PRIMARY KEY,mask INTEGER)');
 for(let i=0;i<20;i++)source.conn.prepare('INSERT INTO robot_minute_health VALUES(?,?)').run(begin+i,i===6?31:63);
 for(const [i,n] of [[12,4],[18,10]])source.conn.prepare("INSERT INTO count_minutes VALUES('t4',?,?,'pageview')").run(begin+i,n);
 const partial=await snapshot(env,begin,end-5,names);
 assert.ok(partial.cases.every(c=>Object.keys(c.blockStatus).length===0));
 const report=await snapshot(env,begin,end,names);
 const item=report.cases.find(c=>c.tool==='t4');
 assert.deepEqual(item.bins,{0:100,3:10});
 assert.deepEqual(item.blockStatus,{0:'count',2:'low',3:'count'});
 const early=report.cases.find(c=>c.tool==='t0');
 assert.equal(early.blockStatus[0],undefined); // peak straddles midnight
 assert.equal(early.blockStatus[1],'zero');
 assert.equal(early.blockStatus[2],undefined); // incomplete minute at +6
 assert.equal(batches.filter(b=>b[0][0].includes('robot_minute_health')).length,1);
 assert.equal(local.some(sql=>sql.includes('robot_minute_health')),false);
 assert.doesNotMatch(JSON.stringify(report),/"mask"|minute":/);
});

test('missing or inconsistent VPS coverage never turns a blank into a measured zero',async t=>{
 const {env,control}=fixture(t);
 const complete=Array.from({length:10},(_,i)=>({minute:begin+i}));
 for(const invalid of [{minute:begin},{minute:begin-1},{minute:end},{minute:String(begin)}]){
  control.response=items=>items[0][0].includes('robot_minute_health')?
   Response.json({results:[{success:true,results:[...complete,invalid]}]}):null;
  const result=await snapshot(env,begin,end,names);
  assert.ok(result.cases.every(c=>Object.keys(c.blockStatus).length===0&&c.bins[0]===100));
 }
});

test('a burst remainder cannot acquire a low label, and incomplete totals skip the HTTP lookup',async t=>{
 const {env,source,local}=fixture(t);
 source.conn.exec('CREATE TABLE robot_minute_health(minute INTEGER PRIMARY KEY,mask INTEGER)');
 for(let i=0;i<60;i++)source.conn.prepare('INSERT INTO robot_minute_health VALUES(?,63)').run(begin+i);
 // Peak [11,16) holds 100+15. Subtracting from 118 gives the exact 3 in
 // the prior block. Only the separate context at [21,26) may say low.
 source.conn.prepare("UPDATE count_minutes SET minute=? WHERE tool='t4'").run(begin+14);
 const add=(i,n)=>source.conn.prepare("INSERT INTO count_minutes VALUES('t4',?,?,'pageview')").run(begin+i,n);
 add(10,3);add(15,15);add(21,9);
 const load=async()=> (await snapshot(env,begin,end,names)).cases.filter(c=>c.tool==='t4');
 const [item]=await load();
 assert.equal(item.views,118);
 assert.equal(item.peak,115);
 assert.deepEqual(item.bins,{0:115});
 assert.equal(item.blockStatus[-1],undefined);
 assert.equal(item.blockStatus[0],'count');
 assert.equal(item.blockStatus[1],undefined); // a zero could localise the small remainder
 assert.equal(item.blockStatus[2],'low');
 assert.equal(item.blockStatus[3],'zero');
 add(40,110);
 const multiple=await load();
 assert.equal(multiple.length,2);
 assert.ok(multiple.every(c=>Object.values(c.blockStatus).every(state=>state==='count')));
 assert.deepEqual(local,[]);
});

test('malformed credentials never fall back to a stale REPORTS binding',async t=>{
 const {env,local,batches}=fixture(t);
 for(const value of ['',null,endpoint,endpoint+'#wrong',env.REPORTING_VPS.replace('https:','http:'),
  env.REPORTING_VPS.replace('v1#','v1?key=#'),env.REPORTING_VPS.replace('https://','https://test@')]){
  await assert.rejects(snapshot({...env,REPORTING_VPS:value},begin,end,names),/Reporting unavailable/);
 }
 assert.deepEqual(local,[]);
 assert.deepEqual(batches,[]);
});

test('timeouts, redirects, malformed batches and rejected reads block publication without disclosing details',async t=>{
 const {env,control,local}=fixture(t);
 for(const response of [()=>{throw Error('private-error')},()=>new Response(null,{status:302}),
  ()=>new Response('private-error',{status:503}),()=>new Response('not json'),()=>Response.json({results:[]}),
  ()=>Response.json({results:[{success:false,results:[]}]}),()=>Response.json({results:[{success:true,results:[null]}]})]){
  control.response=response;
  await assert.rejects(snapshot(env,begin,end,names),{message:'Reporting unavailable'});
 }
 assert.deepEqual(local,[]);
});

test('outage during comparison preserves earlier checkpoint and release clock until a complete retry',async t=>{
 const {env,archive,control,state,run,at,local}=fixture(t);
 const old=JSON.stringify({day,minutes:1200,cases:[],bots:[]});
 archive.prepare("INSERT INTO robot_state VALUES('check',?),('checkpoint',?)").run(String(end-10),old);
 // Current-day reads succeed. Failure in the closed-day comparison must
 // not be mistaken for an unavailable optional Cloudflare HTTP summary.
 control.response=items=>items[0][0].includes('traffic_open_minutes')?new Response('private-error',{status:503}):null;
 await assert.rejects(run(),/Archive check failed/);
 assert.equal(local.length,0);
 assert.equal(state('check'),String(end-10));
 assert.equal(state('checkpoint'),old);
 assert.deepEqual(JSON.parse(state('fault')),{minute:end+60,step:'previous-day',type:'reporting'});
 assert.equal(archive.prepare('SELECT count(*) AS n FROM robot_days').get().n,0);
 assert.equal(archive.prepare('SELECT count(*) AS n FROM robot_probes').get().n,1);
 at(end+65);
 control.response=null;
 await run();
 assert.equal(state('check'),String(end+65));
 assert.equal(state('fault'),undefined);
 const saved=archive.prepare('SELECT * FROM robot_days').all();
 assert.equal(saved.length,1);
 assert.equal(saved[0].release_at,end+1440);
 assert.equal(JSON.parse(saved[0].record).cases.length,10);
 assert.deepEqual((await (await feed.fetch(new Request('https://example.org/archive.json'),env)).json()).days,[]);
 at(end+125);
 control.response=()=>new Response('',{status:503});
 await assert.rejects(run(),/Archive check failed/);
 assert.equal(state('check'),String(end+65));
 assert.deepEqual(archive.prepare('SELECT * FROM robot_days').all(),saved);
});

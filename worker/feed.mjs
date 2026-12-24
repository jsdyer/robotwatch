// Public reader. The only binding is the independent Robot Watch archive.
export default {
 async fetch(request,env){
  const u=new URL(request.url);
  if(request.method!=='GET'||u.pathname!=='/archive.json'||u.search)return new Response('Not found',{status:404});
  const now=Math.floor(Date.now()/60000);
  const last=await env.ARCHIVE.prepare("SELECT value FROM robot_state WHERE key='check'").first();
  const checked=Number(last?.value);
  if(!Number.isSafeInteger(checked)||now-checked>180||checked>now)return new Response('Collector unavailable',{status:503});
  const rows=await env.ARCHIVE.prepare('SELECT record FROM robot_days WHERE release_at<=? ORDER BY day DESC LIMIT 90').bind(checked).all();
  return Response.json({version:1,checked_at:new Date(checked*60000).toISOString(),days:rows.results.map(r=>JSON.parse(r.record))},
   {headers:{'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'}});
 }
};

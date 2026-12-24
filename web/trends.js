/* Only compare adjacent, complete UTC observation periods. */
function robotWatchPeriods(archive, length) {
  if (![1,7,30].includes(length)) throw RangeError('Unsupported period');
  const coverage=new Map(archive.coverage.map(row=>[row.day,row.minutes]));
  const day=[...coverage.keys()].sort().at(-1);
  const dateBefore=i=>new Date(Date.parse(day)-i*86400000).toISOString().slice(0,10);
  let consecutive=0;
  while(day && consecutive<2*length && coverage.get(dateBefore(consecutive))===1440)consecutive++;
  if(consecutive<2*length)return {consecutive,day};
  function summarize(offset){
    const first=dateBefore(offset+length-1),last=dateBefore(offset);
    const rows=archive.cases.filter(r=>r.day>=first&&r.day<=last);
    const sum=k=>rows.reduce((total,r)=>total+r[k],0);
    const examined=rows.filter(r=>r.kind==='direct');
    const screened=examined.reduce((total,r)=>total+r.checked,0);
    const flagged=examined.reduce((total,r)=>total+r.flags,0);
    return {first,last,count:rows.length,views:sum('views'),tools:new Set(rows.map(r=>r.tool)).size,
      peak:rows.reduce((peak,r)=>Math.max(peak,r.peak),0),screened,flagged};
  }
  return {consecutive,day,recent:summarize(0),previous:summarize(length)};
}
if(typeof module!=='undefined')module.exports=robotWatchPeriods;

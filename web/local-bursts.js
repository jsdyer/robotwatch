// Client-only analysis. No file, tool name or imported count goes into a URL.
const localBursts = (() => {
function detect(text, minimum=100){
 // Five rows of up to eight digits each. Replay bins under ten stay hidden.
 if(!Number.isSafeInteger(minimum)||minimum<10||minimum>499999995)throw Error('Enter a whole number from 10 to 499,999,995 for the five-minute minimum.');
 const lines=text.trim().replace(/^\uFEFF/,'').split(/\r?\n/);
 if(lines.shift()!=='tool,minute,views,screened,flagged'||!lines.length||lines.length>25000)throw Error('Use the exact five-column header and 1 to 25,000 data rows.');
 const series=new Map();
 for(const [i,line] of lines.entries()){
  const [id,time,views,measured,flagged,...rest]=line.split(',');
  const bad=()=>{throw Error('Check the format or totals on line '+(i+2)+'.')};
  if(rest.length||!/^[a-z][a-z0-9-]{0,45}$/.test(id)||!/^20\d\d-\d\d-\d\dT\d\d:\d\dZ$/.test(time)||![views,measured,flagged].every(n=>/^\d{1,8}$/.test(n)))bad();
  const t=Date.parse(time)/60000,v=Number(views),m=Number(measured),f=Number(flagged);
  if(!Number.isInteger(t)||new Date(t*60000).toISOString().slice(0,16)+'Z'!==time||v<m||m<f||v===0)bad();
  const group=id+'|'+time.slice(0,10);
  if(!series.has(group))series.set(group,[]);
  series.get(group).push({t,v,m,f});
 }
 const out=[];
 for(const [group,rows] of series){
  const name=group.split("|")[0];
  rows.sort((a,b)=>a.t-b.t);
  let left=0,sum=0,run=null;
  const groups=[];
  for(let j=0;j<rows.length;j++){
   const {t,v}=rows[j];if(j&&rows[j-1].t===t)throw Error('A tool has multiple rows in the same minute. Combine them before importing.');
   sum+=v;while(rows[left].t<t-4)sum-=rows[left++].v;
   if(sum<minimum)continue;
   if(!run||t>rows[run.hi].t+5){run={lo:left,hi:j,peak:sum,a:t-4};groups.push(run)}
   run.hi=j;
   if(sum>run.peak){run.peak=sum;run.a=t-4}
  }
  let pos=0;
  for(const g of groups){
   const item={name,day:new Date(rows[g.lo].t*60000).toISOString().slice(0,10),duration:rows[g.hi].t-rows[g.lo].t+1,views:0,checked:0,flags:0,peak:g.peak,peak1:0,bins:{}};
   // Keep the earliest tied peak. Use only active minutes in this UTC day.
   item.peakMinutes=rows.slice(g.lo,g.hi+1).map(r=>r.t).filter(t=>t>=g.a&&t<=g.a+4);
   for(let k=g.lo;k<=g.hi;k++){
    const {v,m,f}=rows[k];item.views+=v;item.checked+=m;item.flags+=f;item.peak1=Math.max(v,item.peak1)
   }
   while(pos<rows.length&&rows[pos].t<g.a-25)pos++;
   for(let i=pos;i<rows.length&&rows[i].t<g.a+20;i++){
    const slot=Math.floor((rows[i].t-g.a)/5);
    item.bins[slot]=(item.bins[slot]||0)+rows[i].v;
   }
   for(const slot of Object.keys(item.bins))if(item.bins[slot]<10)delete item.bins[slot];
   item.kind=item.checked?'direct':'unknown';
   item.id='local-'+out.length;
   out.push(item);
   if(out.length>300)throw Error('Over 300 bursts. Try a shorter period.');
  }
 }
 return out.sort((a,b)=>b.peak-a.peak);
}

function endTime(row){
 const end=row.peakMinutes.at(-1);
 return new Date(end*60000).toISOString().slice(11,16);
}

function overlap(a,b){
 const x=a.peakMinutes, y=b.peakMinutes;
 const gap=Math.abs(x.at(-1)-y.at(-1));
 const shared=x.filter(t=>y.includes(t)).length;
 return {gap,shared};
}

return {detect,endTime,overlap};
})();
if(typeof module!=='undefined')module.exports=localBursts;

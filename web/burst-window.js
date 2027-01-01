// Publication and coverage are independent. Old public bins preserve counts,
// but an omitted slot can never establish a low baseline.
const burstWindow=(()=>{
  function reading(row,k){
    const count=row.bins?.[k],state=row.blockStatus?.[k];
    if(Number.isSafeInteger(count)&&count>=10)
      return {kind:'count',count,checked:state==='count'};
    if(count===undefined&&state==='low')return {kind:'low',count:null,checked:true};
    if(count===undefined&&state==='zero')return {kind:'zero',count:0,checked:true};
    return null;
  }
  function sequence(row){
    const blocks=new Map();
    const peak=reading(row,0);
    if(!peak||peak.count!==row.peak)return blocks;
    blocks.set(0,peak);
    for(const sign of [-1,1]){
      for(let k=sign;k>=-5&&k<=3;k+=sign){
        const r=reading(row,k);
        if(!r)break;
        // Show recorded numeric history with a coverage caveat. A newer
        // case with incomplete checks must never suggest a measured jump.
        if(row.blockStatus&&(!peak.checked||!r.checked))break;
        blocks.set(k,r);
      }
    }
    return blocks;
  }
  function range(rows){
    const series=rows.map(sequence);
    const keys=series.flatMap(s=>[...s.keys()]);
    return {series,start:Math.min(0,...keys),end:Math.max(0,...keys)};
  }
  function label(item,short=false){
    if(!item)return short?'—':'No comparable reading';
    if(item.kind==='low')return short?'<10':'Fewer than 10 views';
    if(item.kind==='zero')return short?'0':'0 recorded views';
    const n=item.count.toLocaleString('en-CA');
    return short?n:n+' views';
  }
  function contrast(row){
    const blocks=sequence(row),prior=blocks.get(-1),peak=blocks.get(0);
    if(!prior||!peak)return null;
    return {before:label(prior),peak:peak.count,checked:prior.checked&&peak.checked,
      low:prior.kind==='low',increase:prior.count===null?null:peak.count-prior.count};
  }
  return {reading,sequence,range,label,contrast};
})();
if(typeof module!=='undefined')module.exports=burstWindow;

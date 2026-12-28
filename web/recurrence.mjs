import {index,calendar,explain} from './recurrence-model.mjs';

const $=key=>document.getElementById('rp-'+key);
const scope=document.getElementById('patterns');
const rules=[...scope.querySelectorAll('.rp-rules button')];
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const matches=n=>n+(n===1?' match':' matches');
let data,kind,focus,touched=false;
function select(day){
  focus=day;
  for(const b of $('bars').children)b.setAttribute('aria-pressed',String(b.value===day.day));
  const target=$('selected'),row=day.row;
  const summary=[day.day+' UTC'];
  if(day.early)summary.push('This check began on '+day.begins+' UTC');
  else if(!row)summary.push('No release for this date');
  else{
    summary.push(matches(day.matches.length));
    if(row.partial)summary.push('Partial day');
    if(row.sampled)summary.push('Sampled estimates');
  }
  target.replaceChildren(el('h3',summary.join(' · ')));
  if(row&&!day.matches.length)target.append(el('p','No published match for this selection. Try another name or date.'));
  for(const hit of day.matches||[]){
    const [label,line]=explain(hit),card=el('div','');
    card.append(el('strong',label),el('p',line));target.append(card);
  }
}
function render(reset){
  if(!data?.dates.length)return;
  for(const b of rules){
    const group=calendar(data,$('day').value,b.value,$('name').value);
    const n=group.filter(d=>d.matches?.length).length;
    b.querySelector('small').textContent=group.every(d=>d.early)?'Before monitoring':n+(n===1?' date':' dates')+' with matches';
  }
  const days=calendar(data,$('day').value,kind,$('name').value);
  const measured=days.filter(d=>d.row);
  const count=d=>d.matches?.length;
  const max=Math.max(1,...measured.map(count));
  $('summary').textContent=measured.length?
    measured.filter(d=>count(d)).length+' of '+measured.length+' measured dates with a match · '+measured[0].day+' to '+measured.at(-1).day:
    'No measured dates for this pattern in the selected period.';
  $('scale').textContent='Day of month · UTC · Select a column'+(measured.length<days.length?' · Dash means no measurement':'');
  const bars=$('bars');
  bars.replaceChildren();
  for(const day of days){
    const b=document.createElement('button'),n=count(day);
    b.type='button';b.value=day.day;
    b.setAttribute('aria-label',day.day+' · '+(day.row?matches(n):day.early?'Before monitoring':'Missing'));
    const bar=el('i','');bar.style.height=day.row?Math.round(n/max*64)+'px':'0';
    b.append(el('b',n??'—'),bar,el('span',day.day.slice(-2)));
    b.onclick=()=>select(day);bars.append(b);
  }
  const selected=reset?null:days.find(d=>d.day===focus?.day);
  select(selected||days.findLast(d=>count(d))||days.at(-1));
}
function choose(button){
  kind=button.value;
  rules.forEach((b,i)=>{
    const selected=b===button;
    b.setAttribute('aria-pressed',String(selected));
    $('guides').children[i].hidden=!selected;
  });
  render(true);
}
async function load(){
  $('retry').hidden=true;
  $('status').textContent='Checking released dates…';
  try{
    const res=await fetch('./data/patterns.json',{credentials:'omit',referrerPolicy:'no-referrer'});
    if(!res.ok)throw Error();
    data=index(await res.json());
    if(!data.dates.length){
      $('status').textContent='Waiting for the first released checks. Each day stays private for at least 24 hours after UTC midnight.';
      return;
    }
    $('name').replaceChildren(new Option('All names',''),...data.names.map(n=>new Option(n,n)));
    $('day').replaceChildren(...data.dates.slice().reverse().map(d=>new Option(d,d)));
    $('status').textContent='Showing up to 14 calendar days at a time. Choose an earlier end date to look back.';
    $('ready').hidden=false;
    const latest=calendar(data,$('day').value,kind,'').findLast(d=>d.row?.signals.length);
    const first=!touched&&latest?.row.signals[0].kind;
    if(first)choose(rules.find(button=>button.value===first));
    else render(true);
  }catch{
    $('ready').hidden=true;
    $('status').textContent='The pattern archive is unavailable. Try again or browse the case files.';
    $('retry').hidden=false;
  }
}
rules.forEach(button=>{
  button.append(el('small',''));
  button.onclick=()=>{touched=true;choose(button);};
});
choose(rules[0]);
$('name').onchange=()=>render(true);
$('day').onchange=()=>{render(false);$('bars').lastChild.click();};
$('retry').onclick=load;
if('IntersectionObserver' in window){
  const io=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)){io.disconnect();load();}
  },{rootMargin:'180px'});
  io.observe(scope);
}else load();

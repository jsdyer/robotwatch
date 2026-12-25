/* Compare published totals only. Adjacent chart blocks can extend beyond a case. */
function robotWatchClue(row, cases) {
  const n = value => value.toLocaleString('en-CA');
  const date = day => new Date(day+'T00:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
  const peer = row.tool && cases.filter(c => c.tool===row.tool && c.day!==row.day &&
    (row.peak1 > c.peak || c.peak1 > row.peak)).sort((a,b)=>b.day.localeCompare(a.day))[0];
  if (peer) {
    const [fast,slow] = row.peak1 > peer.peak ? [row,peer] : [peer,row];
    return {
      title:'When did one minute beat five?',
      fact:fast.name+' drew '+n(fast.peak1)+' views in a single minute on '+date(fast.day)+
        '. That beat the busiest five minutes in its '+date(slow.day)+' case ('+n(slow.peak)+' views).',
      peer
    };
  }
  const before = row.bins[-1];
  if (before && row.peak >= before*5) return {
    title:'How fast did the count jump?',
    fact:'The block before the peak had '+n(before)+' views. The next five minutes had '+n(row.peak)+
      ', about '+n(Math.round(row.peak/before))+' times as many. The earlier block can include views from before this burst.'
  };
  const outside = row.views-row.peak;
  if (outside >= 10 && outside > row.peak*2) return {
    title:'What would a five-minute snapshot miss?',
    fact:n(outside)+' views fell outside the busiest five minutes. That’s '+(100*outside/row.views).toFixed(1)+'% of this '+n(row.duration)+'-minute burst.'
  };
  if (row.bins[1] && row.bins[2] && row.bins[2] < row.bins[1] && row.bins[1] < row.peak) return {
    title:'What happened after the peak?',
    fact:'The chart drops from '+n(row.peak)+' views to '+n(row.bins[1])+' and then '+n(row.bins[2])+
      ' in the next two five-minute blocks. Those blocks can extend beyond the burst.'
  };
  if (row.checked === row.views && row.flags > 0) return {
    title:'What would a popularity chart count?',
    fact:'Including every load gives '+n(row.views)+' views. Removing the '+n(row.flags)+' with automation signals leaves '+
      n(row.views-row.flags)+'. Some automated loads can slip through the filter.'
  };
  return {
    title:'How fast was the busiest minute?',
    fact:n(row.peak1)+' views in one minute works out to one view every '+(60/row.peak1).toPrecision(2)+
      ' seconds on average. The counter cannot tell how evenly the loads arrived.'
  };
}

const robotWatchNetworkFamilies = new Set(['Googlebot','Other Google','Bingbot','OAI-SearchBot','OAI-AdsBot','Amzn-SearchBot','Amzn-User','GPTBot','ChatGPT-User',
  'PerplexityBot','Perplexity-User','Common Crawl','Applebot','DuckDuckGo','Amazonbot','ClaudeBot','Claude-SearchBot','Claude-User']);
function robotWatchAgents(row) {
  // The archive validator enforces the full list of recognised names and thresholds.
  if (row.kind!=='direct' || row.checked!==row.views || !Array.isArray(row.agents) || !row.agents.length) return null;
  const browsers = new Set(['Headless','Edge','Opera','Samsung Internet','Firefox','Chrome','Safari','Other','Unknown']);
  const names = new Set();
  const rows = [];
  let flagged=row.flags, unflagged=row.views-row.flags;
  for (const item of row.agents) {
    if (!item || typeof item.family!=='string' || names.has(item.family) || !Number.isSafeInteger(item.views) || item.views < 10) return null;
    names.add(item.family);
    const signal=!browsers.has(item.family);
    if (signal) flagged-=item.views;
    else unflagged-=item.views;
    const agent={family:item.family, views:item.views, signal};
    const check=item.network;
    if (robotWatchNetworkFamilies.has(item.family) && check && Object.keys(check).length===2 &&
        [check.match,check.outside].every(v=>Number.isSafeInteger(v)&&(v===0||v>=10)) &&
        check.match+check.outside===item.views) {
      agent.network={match:check.match, outside:check.outside};
    }
    rows.push(agent);
  }
  if (![flagged,unflagged].every(v=>v===0||v>=10)) return null;
  rows.sort((a,b)=>b.views-a.views||a.family.localeCompare(b.family));
  return {rows, hidden:flagged+unflagged};
}
if (typeof module!=='undefined') module.exports={robotWatchAgents,robotWatchClue};

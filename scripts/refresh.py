"""Merge delayed public aggregates only. No D1 access, secrets or clock-based backfill."""
from collections import Counter
from datetime import date, datetime, timezone, timedelta
import json
from pathlib import Path
import re
from urllib.request import urlopen, Request

ROOT = Path(__file__).resolve().parents[1]
FEED = 'https://coolcode-robotwatch.jeffdyer.workers.dev/archive.json'
FIELDS = 'name day duration views checked flags peak peak1 reach peakReach all matched bins across tool id kind health'
FAMILIES = set("Googlebot|Other Google|Bingbot|Other Bing|OAI-SearchBot|GPTBot|OAI-AdsBot|Amzn-SearchBot|Amzn-User|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|PerplexityBot|Perplexity-User|Amazonbot|Applebot|Bytespider|Meta|Common Crawl|Internet Archive|DuckDuckGo|Other search|SEO crawlers|Link previews|Other crawler|Headless browser|Script|WebDriver|Unnamed verified bot".split('|'))
BROWSERS = {'Headless','Edge','Opera','Samsung Internet','Firefox','Chrome','Safari','Other','Unknown'}
NETWORK_FAMILIES = {'Googlebot','Other Google','Bingbot','OAI-SearchBot','GPTBot','OAI-AdsBot','Amzn-SearchBot','Amzn-User','ChatGPT-User',
                    'PerplexityBot','Perplexity-User','Common Crawl','Applebot','DuckDuckGo','Amazonbot',
                    'ClaudeBot','Claude-SearchBot','Claude-User'}
INDEXING_FAMILIES = {'Googlebot','Bingbot','OAI-SearchBot','GPTBot','PerplexityBot','Common Crawl',
                     'Applebot','DuckDuckGo','Amazonbot','Amzn-SearchBot','ClaudeBot','Claude-SearchBot'}
EXCLUDED_TOOLS = {'site','robotwatch','noticeguide','pwncheck-kanon'}


def require(ok):
    if not ok:
        raise ValueError('Unexpected, stale or conflicting aggregate. Keeping previous files.')


def keys(row, fields):
    require(isinstance(row,dict) and set(row)==set(fields.split()))


def integer(x, minimum=0, maximum=10**12):
    require(type(x) is int and minimum <= x <= maximum)


def day(value):
    d=date.fromisoformat(value)
    require(d.isoformat()==value)
    return d


def health(h):
    if h is None:
        return
    keys(h,'samples failures slow medianMs')
    integer(h['samples'],1,1440)
    integer(h['failures'],0,h['samples'])
    integer(h['slow'],0,h['samples']-h['failures'])
    if h['samples']==h['failures']:
        require(h['medianMs'] is None)
    else:
        integer(h['medianMs'],0,120000)
        require(h['medianMs']%50==0)


def case_agents(c):
    require(c['kind']=='direct' and c['checked']==c['views'])
    rows=c['agents']
    require(isinstance(rows,list) and 0<len(rows)<=len(FAMILIES)+len(BROWSERS))
    left=[c['views']-c['flags'],c['flags']]
    seen=set()
    for row in rows:
        keys(row,'family views'+(' network' if isinstance(row,dict) and 'network' in row else ''))
        family=row['family']
        require(isinstance(family,str) and family in FAMILIES|BROWSERS and family not in seen)
        seen.add(family)
        integer(row['views'],10,c['views'])
        if 'network' in row:
            require(family in NETWORK_FAMILIES)
            network=row['network']
            keys(network,'match outside')
            for count in network.values():
                integer(count,0,row['views'])
                require(count==0 or count>=10)
            require(network['match']+network['outside']==row['views'])
        left[family in FAMILIES]-=row['views']
    # Both the flagged count and its complement are available to readers.
    require(all(v==0 or v>=10 for v in left))


def case(c):
    require(isinstance(c,dict))
    keys(c,FIELDS + (' agents' if 'agents' in c else '') + (' blockStatus' if 'blockStatus' in c else ''))
    day(c['day'])
    require(re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*', c['tool']) and c['tool'] not in EXCLUDED_TOOLS)
    require(re.fullmatch(re.escape(c['day']+'-'+c['tool']+'-')+'[1-9][0-9]*', c['id']))
    require(1<=len(c['name'])<=200 and c['name'].isprintable())
    integer(c['duration'],1,1440)
    integer(c['views'],100)
    integer(c['peak'],100,c['views'])
    integer(c['peak1'],(c['peak']+4)//5,c['peak'])
    if c['across'] is not None:
        integer(c['across'],c['views'])
    require(c['kind'] in ('direct','context','unknown'))
    if c['kind']=='direct':
        integer(c['checked'],10,c['views'])
        integer(c['flags'],0,c['checked'])
        require(all(v==0 or v>=10 for v in [c['flags'],c['checked']-c['flags'],c['views']-c['checked']]))
    else:
        require(c['checked'] is None and c['flags'] is None)
    if 'agents' in c:
        case_agents(c)
    if c['all'] is not None:
        integer(c['all'],c['views'])
        require(c['matched']==c['duration'] and c['all']==c['across'])
    else:
        require(c['matched'] is None and c['kind']!='context')
    require(isinstance(c['bins'],dict) and c['bins'].get('0')==c['peak'])
    blocks={str(i) for i in range(-5,4)}
    for key,n in c['bins'].items():
        require(key in blocks)
        integer(n,10)
    status=c.get('blockStatus',{})
    require(isinstance(status,dict))
    for key,state in status.items():
        require(key in blocks and state in ('count','low','zero'))
        require((key in c['bins'])==(state=='count'))
        if state!='count':
            # Zero labels can locate suppressed counts by elimination.
            # Both labels are for context outside the possible case extent.
            start=int(key)*5
            require(c['views']==c['peak'] or start+5<=5-c['duration'] or start>=4+c['duration'])
    for k in ('reach','peakReach'):
        if c[k] is None:
            continue
        a,b=map(int,c[k].split('–'))
        require(a>=25 and a%25==0 and b==a+24 and c[k]==f'{a}–{b}' and a<=c['views' if k=='reach' else 'peak'])
    health(c['health'])


def daily_bot(b, shown, outcomes):
    require(isinstance(b,dict))
    keys(b,'day family views'+(' network' if 'network' in b else '')+(' tools' if 'tools' in b else ''))
    day(b['day'])
    family,views=b['family'],b['views']
    require(isinstance(family,str) and family in FAMILIES)
    integer(views,10)
    key=(b['day'],family)
    # Preserve legacy rows with independent coverage. New evidence needs
    # the daily total to cover every published case carrying the same label.
    remainder=views-shown.get(key,0)
    require(not 0 < remainder < 10)
    if key in outcomes or 'network' in b or 'tools' in b:
        require(remainder>=0)
    if 'network' in b:
        require(family in NETWORK_FAMILIES)
        network=b['network']
        keys(network,'match outside')
        for field in ('match','outside'):
            n=network[field]
            integer(n,0,views)
            left=n-outcomes.get(key,{}).get(field,0)
            require((n==0 or n>=10) and (left==0 or left>=10))
        checked=network['match']+network['outside']
        require(checked>=10 and (views==checked or views-checked>=10))
    if 'tools' in b:
        require(family in INDEXING_FAMILIES)
        # No per-tool views are present. The collector enforces the eligible
        # match floor even on days when the split must remain private.
        limit=b['network']['match'] if 'network' in b else views
        require(limit>=10 and isinstance(b['tools'],list) and 0<len(b['tools'])<=limit)
        ids=set()
        for entry in b['tools']:
            keys(entry,'tool name')
            tool,name=entry['tool'],entry['name']
            require(isinstance(tool,str) and len(tool)<=100 and re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*',tool))
            require(tool not in EXCLUDED_TOOLS and tool not in ids)
            require(isinstance(name,str) and name.strip() and len(name)<=200 and name.isprintable())
            ids.add(tool)


def comparison(row, archive):
    stamp = row['day']
    require(row['minutes'] == 1440 and day(stamp) >= date(2026, 12, 25))
    require(day(stamp) + timedelta(days=2) <= day(archive['updated']))
    c = row['comparison']
    require(isinstance(c, dict))
    keys(c, 'requests named sampled views opens' + (' flagged' if 'flagged' in c else ''))
    require(type(c['sampled']) is bool)
    for key in ('requests', 'views'):
        integer(c[key], 10)
    for key in ('named', 'opens', 'flagged'):
        if key in c:
            integer(c[key])
            require(c[key] == 0 or c[key] >= 10)
    shown = sum(b['views'] for b in archive['bots'] if b['day'] == stamp)
    cases = [case for case in archive['cases'] if case['day'] == stamp]
    gap = c['views'] - c['opens']
    differences = [c['requests'] - c['named'], gap, abs(gap - shown),
                   abs(c['views'] - shown), abs(c['views'] - sum(case['views'] for case in cases))]
    if 'flagged' in c:
        differences += [gap - c['flagged'], c['flagged'] - shown,
                        c['flagged'] - sum(case['flags'] or 0 for case in cases)]
    require(all(n == 0 or n >= 10 for n in differences))


def validate(archive):
    keys(archive,'version updated cases bots health coverage')
    require(archive['version']==1 and len(archive['cases'])>=5)
    day(archive['updated'])
    shown={}
    outcomes={}
    for c in archive['cases']:
        case(c)
        for row in c.get('agents',[]):
            key=(c['day'],row['family'])
            shown[key]=shown.get(key,0)+row['views']
            if 'network' in row:
                totals=outcomes.setdefault(key,{'match':0,'outside':0})
                for field in totals:
                    totals[field]+=row['network'][field]
    for b in archive['bots']:
        daily_bot(b,shown,outcomes)
    for h in archive['health']:
        day(h['day'])
        health({k:v for k,v in h.items() if k!='day'})
    for d in archive['coverage']:
        keys(d,'day minutes' + (' comparison' if 'comparison' in d else ''))
        day(d['day'])
        integer(d['minutes'],0,1440)
        if 'comparison' in d:
            comparison(d, archive)
    per_tool=Counter((c['day'],c['tool']) for c in archive['cases'])
    whole={d['day'] for d in archive['coverage'] if d['minutes']==1440}
    for c in archive['cases']:
        if c.get('blockStatus'):
            require(c['day'] in whole)
            if any(state!='count' for state in c['blockStatus'].values()):
                require(per_tool[c['day'],c['tool']]==1)
    for field, unique in [('cases',lambda c:c['id']),('bots',lambda b:(b['day'],b['family'])),
                          ('health',lambda h:h['day']),('coverage',lambda d:d['day'])]:
        rows=archive[field]
        require(len(rows)==len(set(map(unique,rows))))


def merge(existing,feed,now):
    validate(existing)
    result=json.loads(json.dumps(existing))
    keys(feed,'version checked_at days')
    require(feed['version']==1 and isinstance(feed['days'],list))
    checked=datetime.fromisoformat(feed['checked_at'].replace('Z','+00:00'))
    require(timedelta(minutes=-5) <= now-checked <= timedelta(hours=3,minutes=15))
    seen=set()
    for packet in sorted(feed['days'],key=lambda x:x['day']):
        keys(packet,'day cases bots health minutes' + (' comparison' if 'comparison' in packet else ''))
        stamp=packet['day']
        require(day(stamp)>=date(2026,12,24) and day(stamp)+timedelta(days=2)<=min(checked.date(),now.date()) and stamp not in seen)
        seen.add(stamp)
        require(isinstance(packet['cases'],list) and isinstance(packet['bots'],list))
        require(all(isinstance(r,dict) and r.get('day')==stamp for r in packet['cases']+packet['bots']))
        require(all(isinstance(b.get('family'),str) for b in packet['bots']))
        require(all(r['kind']!='context' and r['all'] is None for r in packet['cases']))
        require(len(packet['bots'])==len({b['family'] for b in packet['bots']}))
        if any(d['day']==stamp for d in existing['coverage']):
            # A sealed day cannot acquire, lose or revise a family on replay.
            old=[b for b in existing['bots'] if b['day']==stamp]
            require(len(old)==len(packet['bots']) and all(b in old for b in packet['bots']))
        health(packet['health'])
        incoming={'cases':packet['cases'],'bots':packet['bots'],'coverage':[dict(day=stamp,minutes=packet['minutes'])],
                  'health':[dict(day=stamp,**packet['health'])] if packet['health'] else []}
        if 'comparison' in packet:
            incoming['coverage'][0]['comparison']=packet['comparison']
        for field,rows in incoming.items():
            for row in rows:
                if row not in result[field]:
                    result[field].append(json.loads(json.dumps(row)))
    if checked.date()>=date(2026,12,26):
        require((checked.date()-timedelta(days=2)).isoformat() in seen)
    if result!=existing:
        result['updated']=checked.date().isoformat()
    validate(result)
    return result,{'checked_at':checked.isoformat().replace('+00:00','Z'),'cases':len(result['cases']),
                   'last_released_day':max(seen,default=None),'version':1}


def main(check_only=False):
    path=ROOT/'web/data/archive.json'
    with urlopen(Request(FEED,headers={'Accept':'application/json','User-Agent':'CoolCode-RobotWatch/1.0 (+https://coolcode.ca/robotwatch/)'}),timeout=45) as response:
        require(response.url==FEED and response.headers.get_content_type()=='application/json')
        raw=response.read(8_000_001)
        require(len(raw)<=8_000_000)
    archive,status=merge(json.loads(path.read_text()),json.loads(raw),datetime.now(timezone.utc))
    if check_only:
        print('Read-only live check passed.',status['cases'],'cases. Collector check',status['checked_at'])
        return
    for target,obj in [(path,archive),(path.with_name('status.json'),status)]:
        tmp=target.with_suffix('.tmp')
        tmp.write_text(json.dumps(obj,indent=2,ensure_ascii=False)+'\n')
        tmp.replace(target)
    print('Validated',status['cases'],'public cases. Collector check',status['checked_at'])


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only',action='store_true',help='Validate the feed without changing files.')
    main(check_only=parser.parse_args().check_only)

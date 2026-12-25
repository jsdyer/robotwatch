"""Preserve released Cloudflare HTTP summaries without touching browser reports."""
import json
import re
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from refresh import ROOT, day, require, keys, integer, EXCLUDED_TOOLS, FAMILIES, INDEXING_FAMILIES

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/crawlers'
CATALOGUE = 'https://coolcode.ca/api/v1/tools.json'
START = '2026-12-25'
SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*')
HTTP_ONLY = {'ShapBot','MirendilBot','RiverBot'}
EDGE_FAMILIES = FAMILIES | HTTP_ONLY
TOOL_FAMILIES = INDEXING_FAMILIES | HTTP_ONLY | {'Bytespider','Internet Archive'}


def check(data, latest, *, stored=False):
    keys(data, 'start through days' + (' names' if stored else ''))
    require(data['start'] == START and isinstance(data['days'], list))
    if data['through'] is not None:
        require(day(START) <= day(data['through']) <= latest)
    dates = set()
    used = set()
    for packet in data['days']:
        keys(packet, 'day sampled partial bots')
        stamp = packet['day']
        require(data['through'] is not None and day(START) <= day(stamp) <= day(data['through']))
        require(stamp not in dates and type(packet['sampled']) is bool and type(packet['partial']) is bool)
        dates.add(stamp)
        require(isinstance(packet['bots'], list))
        labels = set()
        for bot in packet['bots']:
            keys(bot, 'family requests tools large missing')
            label = bot['family']
            require(isinstance(label,str) and label in EDGE_FAMILIES and label not in labels)
            labels.add(label)
            integer(bot['requests'],10)
            for key in ('large','missing'):
                if bot[key] is not None:
                    integer(bot[key],0,bot['requests'])
                    require(bot[key] == 0 or bot[key] >= 10)
            require(isinstance(bot['tools'], list) and len(bot['tools'])<=30)
            seen = set()
            total = 0
            for tool in bot['tools']:
                keys(tool,'tool requests')
                slug = tool['tool']
                require(isinstance(slug,str) and len(slug)<=100 and SLUG.fullmatch(slug) and slug not in seen)
                seen.add(slug)
                used.add(slug)
                integer(tool['requests'],10)
                total += tool['requests']
            require(total <= bot['requests'])
            if stored:
                require(not (seen & EXCLUDED_TOOLS) and (label in TOOL_FAMILIES or not seen))
                require(bot['requests'] - total not in range(1,10))
                for key in ('large','missing'):
                    require(bot['requests'] - (bot[key] or 0) not in range(1,10))
    if stored:
        require(isinstance(data['names'],dict) and set(data['names']) == used)
        for title in data['names'].values():
            require(isinstance(title,str) and 0<len(title)<=200 and title.isprintable())
    return used


def merge(old, new, latest, names):
    check(old,latest,stored=True)
    check(new,latest)
    packets = {p['day']:p for p in old['days']}
    titles = {**old['names'],**names}
    for packet in new['days']:
        stamp = packet['day']
        if stamp in packets and packet['partial'] and not packets[stamp]['partial']:
            continue  # Never downgrade a complete day. The launch day remains partial even after repair.
        bots = []
        for bot in packet['bots']:
            count = bot['requests']
            tools = [t for t in bot['tools'] if t['tool'] not in EXCLUDED_TOOLS and bot['family'] in TOOL_FAMILIES]
            require(all(t['tool'] in titles for t in tools))
            tools.sort(key=lambda t:(-t['requests'],t['tool']))
            if count - sum(t['requests'] for t in tools) in range(1,10):
                tools.pop()
            grouped = dict(bot,tools=tools)
            for key in ('large','missing'):
                if count - (bot[key] or 0) in range(1,10):
                    grouped[key] = None
            bots.append(grouped)
        packets[stamp] = dict(packet,bots=sorted(bots,key=lambda b:b['family']))
    used = {t['tool'] for p in packets.values() for b in p['bots'] for t in b['tools']}
    through = max(filter(None,[old['through'],new['through']]),default=None)
    result = dict(start=START,through=through,days=[packets[d] for d in sorted(packets)],
                  names={slug:titles[slug] for slug in sorted(used)})
    check(result,latest,stored=True)
    return result


def read(url):
    request = Request(url,headers={'Accept':'application/json','User-Agent':'CoolCode-RobotWatch/1.0 (+https://coolcode.ca/robotwatch/)'})
    with urlopen(request,timeout=30) as response:
        require(response.geturl()==url and response.status==200 and response.headers.get_content_type()=='application/json')
        raw = response.read(8_000_001)
        require(len(raw)<=8_000_000)
    return json.loads(raw)


def main(check_only):
    path = ROOT/'web/data/requests.json'
    old = json.loads(path.read_text())
    new = read(FEED)
    latest = datetime.now(timezone.utc).date() - timedelta(days=2)
    names = {}
    if check(new,latest) - set(old['names']) - EXCLUDED_TOOLS:
        public = read(CATALOGUE)
        require(public['schema']=='coolcode.catalogue.v1' and len(public['tools'])==public['count'])
        names = {t['id']:t['title'] for t in public['tools']
                 if t['access']=='browser' and t['url']=='https://coolcode.ca/'+t['id']+'/'}
    result = merge(old,new,latest,names)
    print('Validated public HTTP days',len(result['days']),'through',result['through'])
    if not check_only and result != old:
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
        tmp.replace(path)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only',action='store_true')
    main(parser.parse_args().check_only)

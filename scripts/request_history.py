"""Preserve released Cloudflare HTTP summaries without touching browser reports."""
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from singapore import check_study, check_window
from usage_export import check_grid, check_allowance
from refresh import ROOT, day, require, keys, integer, EXCLUDED_TOOLS, FAMILIES, INDEXING_FAMILIES

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/trails'
CATALOGUE = 'https://coolcode.ca/api/v1/tools.json'
START = '2026-12-25'
SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*')
HTTP_ONLY = {'ShapBot','MirendilBot','RiverBot','CoolCode checks'}
EDGE_FAMILIES = FAMILIES | HTTP_ONLY
TOOL_FAMILIES = INDEXING_FAMILIES | HTTP_ONLY | {'Bytespider','Internet Archive'}
BOT_CATEGORIES = {
    'Academic Research','Accessibility','Advertising & Marketing','Aggregator','AI Assistant',
    'AI Crawler','AI Search','Archiver','Feed Fetcher','Monitoring & Analytics','Page Preview',
    'Search Engine Crawler','Search Engine Optimization','Security','Social Media Marketing',
    'Webhooks','Other','Other verified','Unclassified',
}
SIGNALS = {'verification','firewall','responses'}
JOBS = {'Browser tasks','Render checks','Catalogue dates','Delivery checks','Link audit','Other checks'}
MAX_BYTES = 2**53-1
RESPONSE_KINDS = set(('malformed repository config discovery hidden backup cms admin api script '
                      'asset data page server client other').split())
SECURITY_SOURCES = {'Browser Integrity Check','Web Application Firewall','Bot protection','Rate limiting',
                    'Access rules','DDoS protection','Other security service'}
PROBE_KINDS = set(('admin_panels api_probe backup_files boaform camera_dvr cgi_bin env_files hnap '
                   'java_pages jndi_log4j phpmyadmin phpunit sensitive_ext setup_php shell_probe traversal '
                   'vendor wordpress wp_login xmlrpc').split())
PROBE_START = '2026-12-26'
PROBE_SLOTS = 288
PORT_EPOCH = day('2026-12-26')
PANELS = SIGNALS | {'probes', 'portWindow', 'timeGrid', 'allowance', 'workerStudy', 'workerWindow'}


def check_port_window(panel, stamp):
    """A non-overlapping five-day summary belongs only to its final UTC day."""
    keys(panel, 'version start sampled requests distinct peakDistinct')
    integer(panel['version'], 1, 1)
    require(type(panel['sampled']) is bool)
    start = day(stamp) - timedelta(days=4)
    require(start >= PORT_EPOCH and (start - PORT_EPOCH).days % 5 == 0)
    require(panel['start'] == start.isoformat())
    total, distinct, peak = panel['requests'], panel['distinct'], panel['peakDistinct']
    if total is None:
        require(distinct is None and peak is None)
        return
    probe_count(total)
    minimum = 1 if total else 0
    integer(distinct, minimum, min(65533, total))
    integer(peak, minimum, distinct)


def probe_slots(panel):
    """Only complete, non-overlapping five-minute intervals belong to this panel."""
    coverage = panel['coverage']
    require(isinstance(coverage, list) and 1 <= len(coverage) <= PROBE_SLOTS // 2)
    slots = set()
    end = -1
    for span in coverage:
        require(isinstance(span, list) and len(span) == 2)
        integer(span[0], end + 1, PROBE_SLOTS - 1)
        start, end = span
        integer(end, start + 1, PROBE_SLOTS)
        slots.update(range(start, end))
    return slots


def probe_count(value):
    integer(value)
    require(value == 0 or value >= 10)


def check_probes(panel, stamp):
    """Validate the delayed aggregate only. No paths, agent strings or source identifiers."""
    # Archived dates recovered from Cloudflare still follow the release cutoff.
    require(stamp >= PROBE_START)
    keys(panel, 'version sampled coverage matches missing groups bins')
    integer(panel['version'], 1, 1)
    require(type(panel['sampled']) is bool)
    slots = probe_slots(panel)
    total, missing = panel['matches'], panel['missing']
    groups, bins = panel['groups'], panel['bins']
    require(isinstance(groups, list) and len(groups) <= len(PROBE_KINDS))
    require(isinstance(bins, list) and len(bins) <= len(slots))
    if total is None:
        require(missing is None and not groups and not bins)
        return
    probe_count(total)
    if missing is not None:
        probe_count(missing)
        probe_count(total - missing)

    # Both tables partition the same total. Suppression in one table cannot
    # be filled in by assuming that the other table contains the same rows.
    previous = -1
    timed = 0
    for row in bins:
        require(isinstance(row, list) and len(row) == 2)
        slot, count = row
        integer(slot, previous + 1, PROBE_SLOTS - 1)
        require(slot in slots)
        probe_count(count)
        previous = slot
        timed += count
    probe_count(total - timed)
    require(len(bins) < len(slots) or timed == total)

    seen = set()
    grouped = grouped_missing = grouped_other = 0
    for row in groups:
        keys(row, 'kind matches missing')
        kind, count, absent = row['kind'], row['matches'], row['missing']
        require(isinstance(kind, str) and kind in PROBE_KINDS and kind not in seen)
        seen.add(kind)
        integer(count, 10)
        grouped += count
        if absent is not None:
            require(missing is not None)
            probe_count(absent)
            probe_count(count - absent)
            grouped_missing += absent
            grouped_other += count - absent
    require(groups == sorted(groups, key=lambda row: (-row['matches'], row['kind'])))
    probe_count(total - grouped)
    require(len(groups) < len(PROBE_KINDS) or grouped == total)
    if missing is not None:
        probe_count(missing - grouped_missing)
        probe_count(total - missing - grouped_other)


def breakdown(items, labels, allowed, metric):
    require(isinstance(items,list))
    cells = {}
    for item in items:
        keys(item,' '.join([*labels,metric]))
        cell = tuple(item[name] for name in labels)
        require(all(isinstance(s,str) and s in values for s,values in zip(cell,allowed)))
        require(cell not in cells)
        integer(item[metric],10)
        cells[cell] = item[metric]
    return cells


def check_signals(packet):
    for field,allowed in [('firewall',SECURITY_SOURCES),('responses',RESPONSE_KINDS)]:
        if field not in packet:
            continue
        f = packet[field]
        keys(f,'partial sampled events kinds')
        require(type(f['partial']) is bool and type(f['sampled']) is bool)
        require(field!='firewall' or f['sampled'])
        counts = breakdown(f['kinds'],['kind'],[allowed],'events')
        if f['events'] is None:
            require(not counts)
        else:
            integer(f['events'])
            require(f['events']==0 or f['events']>=10)
            remainder = f['events'] - sum(counts.values())
            require(remainder==0 or remainder>=10)
    if 'verification' in packet:
        v = packet['verification']
        keys(v,'partial sampled categories byAgent')
        require(type(v['partial']) is bool and type(v['sampled']) is bool)
        categories = breakdown(v['categories'],['category'],[BOT_CATEGORIES],'requests')
        pairs = breakdown(v['byAgent'],['family','category'],
                          [EDGE_FAMILIES | {'No recognised name'},BOT_CATEGORIES],'requests')
        require(('No recognised name','Unclassified') not in pairs)
        # The user-agent totals in bots have separate sampling and coverage.
        # Only compare against published totals from the same category query.
        for (category,),total in categories.items():
            remainder = total - sum(count for (_,name),count in pairs.items() if name==category)
            require(remainder==0 or remainder>=10)


def check_jobs(packet):
    if 'checksPartial' in packet:
        require(type(packet['checksPartial']) is bool)
    if 'checks' not in packet:
        return
    jobs = packet['checks']
    require(isinstance(jobs,list))
    if not jobs:
        return
    own = next((r for r in packet['bots'] if r['family']=='CoolCode checks'),None)
    require(own is not None and 'bytes' in own)
    seen = set()
    requests, size = own['requests'], own['bytes']
    for row in jobs:
        keys(row,'job requests bytes')
        label = row['job']
        require(isinstance(label,str) and label in JOBS and label not in seen)
        seen.add(label)
        integer(row['requests'],10,requests)
        integer(row['bytes'],0,size)
        requests -= row['requests']
        size -= row['bytes']
    # A small omitted job must not be recoverable by subtraction.
    require(requests>=10 or requests==size==0)


# This is the reviewed public projection only. The trace itself stays private
# until it appears on an eligible, closed day with a matching tool total.
AIRPORT_DIGEST = '0dfd7761126036eb538f3e764e59eae3f2f3724f1b1774781a19e83123248382'


def check_trails(packet):
    if 'trails' not in packet:
        return
    trails = packet['trails']
    keys(trails, 'partial sampled runs' + (' replay' if 'replay' in trails else ''))
    require(type(trails['partial']) is bool and type(trails['sampled']) is bool)
    require(isinstance(trails['runs'], list) and len(trails['runs']) <= 30)
    published = {(b['family'], t['tool']): t['requests'] for b in packet['bots'] for t in b['tools']
                 if b['family'] in TOOL_FAMILIES - {'CoolCode checks'} and t['tool'] not in EXCLUDED_TOOLS}
    seen = set()
    for run in trails['runs']:
        keys(run, 'family tool requests distinct minutes ordered')
        require(isinstance(run['tool'], str) and isinstance(run['family'], str))
        key = run['family'], run['tool']
        require(key in published and key not in seen)
        seen.add(key)
        integer(run['minutes'], 3, 20)
        integer(run['distinct'], 100, 4096)
        integer(run['requests'], run['distinct'], min(published[key], 2*run['distinct']))
        require(type(run['ordered']) is bool and
                (not run['ordered'] or (run['tool'] == 'flightweather' and run['distinct'] <= 3369)))
        require(published[key]-run['requests'] not in range(1, 10))
        require(run['requests']-run['distinct'] not in range(1, 10))
    if 'replay' not in trails:
        return
    trace = trails['replay']
    keys(trace, 'day family tool size sitemap closed listed regions bins')
    require(packet['day'] == trace['day'] == '2026-12-25' and trace['family'] == 'MirendilBot'
            and trace['tool'] == 'flightweather')
    key = trace['family'], trace['tool']
    require(key in published)
    require(hashlib.sha256(json.dumps(trace, separators=(',', ':')).encode()).hexdigest() == AIRPORT_DIGEST)
    integer(trace['size'], 1, 10000)
    require(len(trace['bins']) == 15)
    last = 0
    total = 0
    for i, (minute, requests, positions) in enumerate(trace['bins']):
        integer(minute, 0, 1439)
        require(minute == trace['bins'][0][0] + i + int(i > 0))
        integer(requests, 10)
        require(10 <= len(positions) <= requests)
        for position in positions:
            integer(position, last+1, trace['size'])
            last = position
        total += requests
    require(total <= published[key] and published[key]-total not in range(1, 10))


def check(data, latest, *, stored=False):
    keys(data, 'start through days' + (' names' if stored else ''))
    require(data['start'] == START and isinstance(data['days'], list))
    if data['through'] is not None:
        require(day(START) <= day(data['through']) <= latest)
    dates = set()
    used = set()
    for packet in data['days']:
        require(isinstance(packet,dict))
        keys(packet, 'day sampled partial bots ' + ' '.join(set(packet) & (PANELS | {'checks','checksPartial','trails'})))
        stamp = packet['day']
        require(data['through'] is not None and day(START) <= day(stamp) <= day(data['through']))
        require(stamp not in dates and type(packet['sampled']) is bool and type(packet['partial']) is bool)
        dates.add(stamp)
        require(isinstance(packet['bots'], list))
        labels = set()
        for bot in packet['bots']:
            keys(bot, 'family requests tools large missing' + (' bytes' if 'bytes' in bot else ''))
            if 'bytes' in bot:
                integer(bot['bytes'],0,MAX_BYTES)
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
                if label in TOOL_FAMILIES:
                    used.add(slug)
                integer(tool['requests'],10)
                total += tool['requests']
            require(total <= bot['requests'])
            if stored:
                require(not (seen & EXCLUDED_TOOLS) and (label in TOOL_FAMILIES or not seen))
                require(bot['requests'] - total not in range(1,10))
                for key in ('large','missing'):
                    require(bot['requests'] - (bot[key] or 0) not in range(1,10))
        check_signals(packet)
        if 'probes' in packet:
            check_probes(packet['probes'], stamp)
        if 'portWindow' in packet:
            check_port_window(packet['portWindow'], stamp)
        if 'workerWindow' in packet:
            check_window(packet['workerWindow'], stamp)
        if 'workerStudy' in packet:
            check_study(packet['workerStudy'])
        check_grid(packet)
        if 'allowance' in packet:
            check_allowance(packet['allowance'])
        check_jobs(packet)
        check_trails(packet)
    if stored:
        require(isinstance(data['names'],dict) and set(data['names']) == used)
        for title in data['names'].values():
            require(isinstance(title,str) and 0<len(title)<=200 and title.isprintable())
    return used


def merge(old, new, latest, names):
    check(old,latest,stored=True)
    check(new,latest)
    packets = {p['day']:p for p in old['days']}
    titles = {**names, **old['names']}
    for packet in new['days']:
        stamp = packet['day']
        previous = packets.get(stamp,{})
        # Incomplete retries of one series can still supply another series.
        if previous and packet['partial'] and not previous['partial']:
            packet = dict(previous, **{k:v for k,v in packet.items() if k in PANELS})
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
        updated = dict(packet,bots=sorted(bots,key=lambda b:b['family']))
        for field in SIGNALS:
            if field in previous and (field not in updated or
                                      updated[field]['partial'] and not previous[field]['partial']):
                updated[field] = previous[field]
        # Revisions replace the entire panel. Never splice incompatible
        # counts across retries or drop a previously covered interval.
        # Preserve historical resource readings if the latest pass lacks
        # one source. These are independent of HTTP family corrections.
        for field in ('workerStudy','workerWindow'):
            if field in previous and field not in updated:
                updated[field] = previous[field]
        # Independent samples may arrive on different retries.
        # Keep each whole sample when the source omits it.
        for key in ('legacy', 'pulse', 'followup', 'checks'):
            prior_sample = previous.get('workerWindow', {}).get(key)
            if prior_sample and key not in updated['workerWindow']:
                updated['workerWindow'] = {**updated['workerWindow'], key: prior_sample}
        # The label split belongs to one specific count. A corrected or
        # withheld Care Compass total invalidates the previous breakdown.
        old_window = previous.get('workerWindow', {})
        new_window = updated.get('workerWindow', {})
        if ('mix' in old_window and 'mix' not in new_window
                and old_window['rows'][2][7] == new_window['rows'][2][7]):
            updated['workerWindow'] = dict(new_window, mix=old_window['mix'])
        if 'allowance' in previous:
            merged = previous['allowance'].copy()
            for k, v in updated.get('allowance', {}).items():
                if v is not None:
                    merged[k] = v
            updated['allowance'] = merged
        if 'timeGrid' in previous and 'timeGrid' not in updated:
            # Corrections can make an old grid unsafe. Never carry mismatched
            # totals or combine cells from two different measurements.
            try:
                def signature(entry):
                    return sorted((b['family'], b['requests'], b.get('bytes')) for b in entry['bots'])
                require(signature(previous) == signature(updated))
                check_grid(dict(updated, timeGrid=previous['timeGrid']))
                updated['timeGrid'] = previous['timeGrid']
            except ValueError:
                pass
        if 'probes' in previous:
            prior = previous['probes']
            current = updated.get('probes', prior)
            before, after = probe_slots(prior), probe_slots(current)
            if not before <= after or (before == after and current['sampled'] and not prior['sampled']):
                current = prior
            updated['probes'] = current
        if 'portWindow' in previous:
            prior = previous['portWindow']
            current = updated.get('portWindow', prior)
            updated['portWindow'] = prior if current['sampled'] and not prior['sampled'] else current
        # Keep approved observations across rolling windows and transient
        # feed omissions, only while the matching totals remain eligible.
        if 'trails' in previous:
            old_trails = previous['trails']
            candidate = updated.get('trails', old_trails)
            if 'replay' in old_trails and 'replay' not in candidate:
                candidate = dict(candidate, replay=old_trails['replay'])
            try:
                check_trails(dict(updated, trails=candidate))
                updated['trails'] = candidate
            except ValueError:
                pass  # A corrected total may exclude the previous run.
        packets[stamp] = updated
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


def catalogue_names(required, saved):
    """Retain old labels. Resolve a first appearance even after a tool moved."""
    needed = required - set(saved) - EXCLUDED_TOOLS
    if not needed:
        return {}
    public = read(CATALOGUE)
    require(public['schema'] == 'coolcode.catalogue.v1' and len(public['tools']) == public['count'])
    active = {t['id']: t for t in public['tools']
              if t['access'] == 'browser' and t['url'] == 'https://coolcode.ca/' + t['id'] + '/'}
    names = {}
    for slug in sorted(needed):
        require(isinstance(slug, str) and len(slug) <= 100 and SLUG.fullmatch(slug))
        if slug in active:
            tool = active[slug]
        else:
            # The directory lists only hosts. Its public per-tool API retains
            # aliases at /<host>/<original-id>/, including after a merger.
            tool = read(f'https://coolcode.ca/api/v1/tools/{slug}.json')
            require(tool['id'] == slug and tool['access'] == 'browser')
            host = re.fullmatch(r'https://coolcode[.]ca/([a-z0-9-]+)/' + re.escape(slug) + '/', tool['url'])
            require(host and host[1] not in EXCLUDED_TOOLS)
            # Community Directory is an editorial section of the main site.
            # Mirror the catalogue's single allowed section/alias pair.
            if (host[1], slug) == ('directory', 'doctorcompass'):
                source = 'https://github.com/jsdyer/jsdyer.github.io'
            else:
                require(host[1] in active)
                source = active[host[1]]['source'].rstrip('/')
            require(tool['source'] == source + '/tree/main/merged/' + slug)
        title = tool['title']
        require(isinstance(title, str) and 0 < len(title) <= 200 and title.isprintable())
        names[slug] = title
    return names


def import_http(check_only):
    path = ROOT/'web/data/requests.json'
    old = json.loads(path.read_text())
    # Each companion importer validates and updates its own part of the archive.
    # Updating the HTTP series must never drop a case or another series.
    companions = {key: old.pop(key) for key in ('studies', 'behaviour', 'comparison', 'patterns', 'distributed', 'openReviews', 'botClaims', 'certificateWatch') if key in old}
    new = read(FEED)
    latest = datetime.now(timezone.utc).date() - timedelta(days=2)
    names = catalogue_names(check(new, latest), old['names'])
    result = merge(old,new,latest,names)
    print('Validated public HTTP days',len(result['days']),'through',result['through'])
    if not check_only and result != old:
        result.update(companions)
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
        tmp.replace(path)


def main(check_only):
    import behaviour, bot_claims, certificate_watch, distributed_cases, http_cases, open_reviews, patterns, studies
    # Each import replaces the snapshot atomically. An outage in one feed
    # leaves its previous section intact and still allows the others to run.
    failed = []
    for label, fetch in [('HTTP history', import_http), ('crawler experiments', studies.main),
                         ('crawler behaviour', behaviour.main), ('crawler patterns', patterns.main),
                         ('automatic HTTP cases', http_cases.main), ('distributed opens', distributed_cases.main),
                         ('counter reviews', open_reviews.main), ('bot claims', bot_claims.main),
                         ('certificate watch', certificate_watch.main)]:
        try:
            fetch(check_only)
        except Exception as error:
            failed.append(label)
            print(f'::warning::{label} unavailable ({type(error).__name__}). Keeping prior observations.')
    if failed:
        raise RuntimeError('Cannot refresh ' + ', '.join(failed))


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only',action='store_true')
    main(parser.parse_args().check_only)

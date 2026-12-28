"""Archive delayed recurrence flags and only the approved public case projections."""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re

from behaviour import DIRECTORIES
from refresh import ROOT, day, integer, keys, require
from request_history import JOBS, MAX_BYTES, START, read
from studies import FAMILIES

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/patterns'
EMPTY = dict(version=1, days=[], cases=[])
SPLIT_TOOLS = set(DIRECTORIES) | {'planetpapers', 'importtrail', 'lightkeeper'}
SITE_RULES = ('continuous', 'pauses', 'render')
SITE_FAMILIES = FAMILIES | {'meta-webindexer', 'SERankingBacklinksBot', 'Baiduspider', 'Baiduspider-render'}
SEQUENCE_RULES = ('backoff', 'batches', 'cutoff', 'redirect')
SEQUENCE_FAMILIES = SITE_FAMILIES | {'MJ12bot', 'AhrefsBot'}
SEQUENCE_START = '2026-12-27'
WATCH = ('airport-gap', 'ix-ledger', 'sitemap-clock', 'browser-tasks')
WATCH_RULES = ('outside', 'focus', 'clock', 'self')
WATCH_START = '2026-12-28'
WATCH_FAMILIES = SEQUENCE_FAMILIES | {'SeltzSitemapFetcher'}
RULES = ('boundary', 'sitemap', 'rhythm', 'split') + SITE_RULES + SEQUENCE_RULES + WATCH_RULES
STUDIES = {
    'seranking-errors': 'gaps',
    'mj12bot': 'bursts',
    'ahrefsbot': 'passes',
    'keenable-redirects': 'groups',
}
COMPARISONS = {
    'meta-webindexer': ('meta-webindexer', 'SemrushBot'),
    'seranking': ('SERankingBacklinksBot', 'meta-webindexer'),
    'baiduspider': ('Baiduspider', 'Baiduspider-render'),
}
# Exact compact JSON digests pin each individually reviewed projection. A future
# detector match can enter the ledger but never generate a case by itself.
DIGESTS = {
    '2026-12-25-shapbot': '911d7dc59959849c641254ccfad7aa5283271185596e572dd712b274ddd1793a',
    '2026-12-26-perplexitybot': 'b8203fffc40072a0eb4ad36685ee027edcd8bfc389b011aceb628211b227bb96',
    '2026-12-26-riverbot': 'febfe543ef84b89c2423384e9936ce36fb63774ecfa91fba6258a7ef3c5b16f7',
    '2026-12-26-planet-papers': '4d08e32182989c4aae5edd775b2d1f692e2bb161f656c87fcb999ceed5b0718a',
    '2026-12-26-meta-webindexer': '34ac2ce3dbc86412dd9d9d862bca6be6b62e5ef6fb45e2d834165bcff6ae38d9',
    '2026-12-26-seranking': 'bf724a29563c834ec84a4edb265b8ae89f2219b841a50079aa4151e635b1ca4b',
    '2026-12-26-baiduspider': 'a9e6669ec51a8105f62c527b575b98563220a4a5024f66d8b982ee227804e597',
    '2026-12-26-seranking-errors': '9f84961c08d94d582ddb8110ca57af1108f9f61b6b74cb15a54ecbf9435f4ea4',
    '2026-12-26-mj12bot': '4eb7c2983294c5d98042a83d29d1a5fe4902eeae44fb0b9201ad96ed76dd585a',
    '2026-12-26-ahrefsbot': '07d1de0e25b9128e04289562d0664f1b150907bc193b0bf7707cda8e22a94007',
    '2026-12-26-keenable-redirects': '11ed66391e32c028c99e04917768a972e22118baeab321aff0b8ebfaac208faf',
    '2026-12-28-airport-gap': '0cc8a613aa7cc299f02eea2b584195f0d04cf9b768d7b591426f0c6b3547afcc',
    '2026-12-27-ix-ledger': '061631071a6a4652351450c1a412fce9e2ce93afb68f5b3a29b0d79df4f567b9',
    '2026-12-28-sitemap-clock': '5ec9a9a9a240abc3c04802dd32680c3924bf0f14d5477cf5bd3469eec6ad7d66',
    '2026-12-27-browser-tasks': '0f64979ac326c4f3203ff32f29c69ee4376d6ed39591c0e5578cba4daad849a1',
}


def band(value, minimum=0):
    integer(value, minimum, 100)
    require(value % 10 == 0)


def name(family, allowed=FAMILIES):
    require(isinstance(family, str) and family in allowed)


def check_day(row, latest):
    keys(row, 'day sampled partial signals')
    require(isinstance(row['day'], str) and day(START) <= day(row['day']) <= latest)
    require(type(row['sampled']) is bool and type(row['partial']) is bool)
    require(isinstance(row['signals'], list))
    seen = set()
    for hit in row['signals']:
        keys(hit, 'kind family other tool volume metric')
        kind, tool, family, other = hit['kind'], hit['tool'], hit['family'], hit['other']
        require(kind in RULES and (isinstance(tool, str) or tool is None))
        volume, metric = hit['volume'], hit['metric']
        if kind in WATCH_RULES:
            require(row['day'] >= WATCH_START and other is None)
            if kind == 'outside':
                name(family, WATCH_FAMILIES)
                require(tool in DIRECTORIES)
                available = DIRECTORIES[tool][1]
                integer(volume, 100, available)
                band(metric)
                require(metric == volume * 10 // available * 10)
            elif kind == 'focus':
                name(family)
                require(tool and re.fullmatch('[a-z0-9][a-z0-9-]{0,79}', tool))
                integer(volume, 1000)
                band(metric, 80)
            elif kind == 'clock':
                name(family, WATCH_FAMILIES)
                require(tool is None)
                integer(volume, 3)
                integer(metric, 5, 720)
            else:
                require(family == 'CoolCode checks' and tool is None)
                integer(volume, 10000)
                band(metric, 40)
        elif kind in SEQUENCE_RULES:
            require(row['day'] >= SEQUENCE_START and tool is None and other is None)
            name(family, SEQUENCE_FAMILIES)
        else:
            name(family, SITE_FAMILIES if kind in SITE_RULES else FAMILIES)
        if kind == 'backoff':
            integer(volume, 20)
            integer(metric, 900, 21600)
        elif kind == 'batches':
            integer(metric, 3)
            integer(volume, 40 * metric)
        elif kind == 'cutoff':
            integer(metric, 2)
            integer(volume, 20 * metric)
        elif kind == 'redirect':
            integer(volume, 50)
            band(metric, 80)
        elif kind == 'continuous':
            require(other is None and tool is None)
            integer(metric, 720, 1440)
            integer(volume, 720, metric)
            require(100 * volume >= 99 * metric)
        elif kind == 'pauses':
            require(other is None and tool is None)
            integer(volume, 45, 120)
            integer(metric, 45, 120)
            require(abs(volume - metric) <= 5)
        elif kind == 'render':
            require(tool is None and (family, other) == COMPARISONS['baiduspider'])
            integer(volume, 40)
            band(metric, 60)
        elif kind == 'split':
            name(other)
            require(family != other and tool in SPLIT_TOOLS)
            integer(volume, 100)
            band(metric, 30)
        elif kind not in WATCH_RULES:
            require(other is None)
            if kind == 'rhythm':
                require(tool is None)
                integer(volume, 10, 1440)
                integer(metric, 5, 1439)
            else:
                require(tool in DIRECTORIES)
                if kind == 'boundary':
                    require(tool == 'lakeprofiles')
                    inside, outside, pct = 594, 2125, 80
                    band(metric, 70)
                else:
                    inside, outside = DIRECTORIES[tool]
                    pct = 90
                    band(metric, 80)
                # Bound the combined reach without filling any withheld cell.
                integer(volume, (inside * pct + 99) // 100, inside + outside // 20)
        identity = kind, family, other, tool
        require(identity not in seen)
        seen.add(identity)


def check_comparison(case, key):
    paths = key == 'baiduspider'
    keys(case, 'id day from until series' + ('' if paths else ' ends'))
    stamp = '%Y-%m-%dT%H:%M:00Z'
    start, stop = (datetime.strptime(case[field], stamp) for field in ('from', 'until'))
    require(start < stop <= start + timedelta(days=1))
    require((stop - timedelta(minutes=1)).date() == day(case['day']))
    minutes = int((stop - start).total_seconds() // 60)
    require(isinstance(case['series'], list) and len(case['series']) == 2)
    if not paths:
        ends = case['ends']
        require(isinstance(ends, list) and ends and ends[-1] == minutes)
        for previous, end in zip([0] + ends, ends):
            integer(end, previous + 1, minutes)
    for row, family in zip(case['series'], COMPARISONS[key]):
        if paths:
            keys(row, 'family pages json scripts pageBand assetBand')
            for field in ('pages', 'json', 'scripts'):
                if row[field] is not None:
                    integer(row[field])
                    require(row[field] == 0 or row[field] >= 10)
            band(row['pageBand'])
            band(row['assetBand'])
            require(row['pageBand'] + row['assetBand'] <= 100)
        else:
            keys(row, 'family counts active peak peakAt gaps')
            for field in ('counts', 'active'):
                require(isinstance(row[field], list) and len(row[field]) == len(ends))
            integer(row['peak'], 10)
            integer(row['peakAt'], 0, minutes - 1)
            require(isinstance(row['gaps'], list))
            if family == 'SERankingBacklinksBot':
                require(len(row['gaps']) >= 2)
            silent = set()
            previous = -1
            for gap in row['gaps']:
                require(isinstance(gap, list) and len(gap) == 2)
                offset, length = gap
                integer(offset, previous + 1, minutes - 1)
                integer(length, 1, minutes - offset)
                previous = offset + length
                silent.update(range(offset, previous))
            require(row['peakAt'] not in silent)
            previous = 0
            for end, count, active in zip(ends, row['counts'], row['active']):
                integer(active, 0, end - previous)
                require(active == sum(i not in silent for i in range(previous, end)))
                integer(count, max(active, 10) if active else 0, active * row['peak'])
                if previous <= row['peakAt'] < end:
                    require(count >= row['peak'] + active - 1)
                previous = end
        require(row['family'] == family)


def check_study(case, key):
    """Only the reviewed, grouped observations belong in these replays."""
    field = STUDIES[key]
    keys(case, 'id day from until ' + field + (' bins' if field == 'gaps' else ''))
    stamp = '%Y-%m-%dT%H:%M:00Z'
    start, stop = (datetime.strptime(case[col], stamp) for col in ('from', 'until'))
    require(start < stop <= start + timedelta(days=2))
    require((stop - timedelta(minutes=1)).date() == day(case['day']))
    minutes = int((stop - start).total_seconds() // 60)
    rows = case[field]
    require(isinstance(rows, list) and len(rows) >= 2)
    if field == 'gaps':
        require(isinstance(case['bins'], list) and len(case['bins']) == (minutes + 4) // 5)
        for count in case['bins']:
            if count is not None:
                integer(count)
                require(count == 0 or count >= 10)
    previous = -1
    previous_end = 0
    for row in rows:
        require(isinstance(row, dict))
        at = row.get('at')
        integer(at, previous + 1, minutes - 1)
        previous = at
        if field == 'gaps':
            keys(row, 'tool at quiet status adjacent jump')
            require(row['tool'] in ('salmonlines', 'telecompulse', 'carecompass', 'importtrail'))
            integer(at, 1)
            integer(row['quiet'], 2, minutes - at - 1)
            integer(row['status'], 100, 599)
            previous = at + row['quiet']
            # A whole five-minute group within the gap must contain no observations.
            for idx in range((at + 4) // 5, previous // 5):
                require(case['bins'][idx] == 0)
            if row['adjacent'] is None:
                require(row['jump'] is None)
            else:
                require(type(row['adjacent']) is bool)
                integer(row['jump'], -1000000, 1000000)
        elif field == 'bursts':
            keys(row, 'at duration count tool top')
            require(row['tool'] in ('postmarkplaces', 'terminalpulse', 'lobbytrail', 'bidwindow', 'cancon-atlas'))
            integer(row['duration'], 1, (minutes - at) * 60 - 1)
            integer(row['count'], 40)
            integer(row['top'], 10, row['count'])
            previous += row['duration'] // 60
        elif field == 'passes':
            keys(row, 'at duration size seen last missing')
            integer(row['duration'], 1, (minutes - at) * 60 - 1)
            integer(row['size'], 20, 50000)
            integer(row['last'], 20, row['size'])
            integer(row['seen'], 20, row['last'])
            missing = row['missing']
            require(isinstance(missing, list) and len(missing) == row['last'] - row['seen'])
            for i, position in enumerate(missing):
                integer(position, missing[i - 1] + 1 if i else 1, row['last'] - 1)
            previous += row['duration'] // 60
        else:
            keys(row, 'at until redirects paired')
            integer(row['until'], at + 1, minutes)
            integer(row['redirects'], 10)
            integer(row['paired'], 0, row['redirects'])
            require(at == previous_end)
            previous_end = row['until']
    if field == 'groups':
        require(previous_end == minutes)


def visible(value, limit=10**12):
    if value is not None:
        integer(value, 0, limit)
        require(value == 0 or value >= 10)


def check_watch(case, key):
    """Check the structure as well as the exact digest before generating HTML."""
    if key in ('airport-gap', 'sitemap-clock'):
        stop = datetime.strptime(case['until'], '%Y-%m-%dT%H:%M:00Z')
        require(stop.date() == day(case['day']))
    if key == 'airport-gap':
        keys(case, 'id day until rows')
        expected = {(stamp, family, tool)
                    for stamp, family in [(START, 'MirendilBot'), ('2026-12-27', 'SERankingBacklinksBot'),
                                          (case['day'], 'SERankingBacklinksBot')]
                    for tool in DIRECTORIES}
        require(isinstance(case['rows'], list))
        for row in case['rows']:
            keys(row, 'day family tool listed unlisted')
            k = row['day'], row['family'], row['tool']
            require(k in expected)
            expected.remove(k)
            for col, size in zip(('listed', 'unlisted'), DIRECTORIES[row['tool']]):
                visible(row[col], size)
            if row['tool'] == 'flightweather' and row['day'] != '2026-12-27':
                require(row['listed'] == 0)
                integer(row['unlisted'], 100)
        require(not expected)
    elif key == 'sitemap-clock':
        keys(case, 'id day until passes')
        finishes = {'SeltzSitemapFetcher': 'importtrail', 'AhrefsBot': 'openseed'}
        require(isinstance(case['passes'], list))
        last = {}
        for row in case['passes']:
            keys(row, 'family day start duration seen finish tied')
            family = row['family']
            name(family, finishes)
            require(row['finish'] == finishes[family] and type(row['tied']) is bool)
            require(row['day'] in ('2026-12-27', case['day']))
            integer(row['start'], 0, 86399)
            integer(row['duration'], 0, 86399)
            integer(row['seen'], 20, 50000)
            start = datetime.fromisoformat(row['day']) + timedelta(seconds=row['start'])
            end = start + timedelta(seconds=row['duration'])
            require(end < stop and (family not in last or start - last[family] > timedelta(seconds=120)))
            last[family] = end
        require(set(last) == set(finishes))
    else:
        focus = key == 'ix-ledger'
        keys(case, 'id day days' + (' tool family' if focus else ' windows'))
        if focus:
            require(case['tool'] == 'ix-ledger' and case['family'] == 'GPTBot')
        else:
            require(isinstance(case['windows'], list) and case['windows'])
            stop = -2
            for item in case['windows']:
                keys(item, 'start end requests')
                integer(item['start'], stop + 2, 1439)
                integer(item['end'], item['start'] + 1, 1440)
                integer(item['requests'], 10)
                stop = item['end']
        require(isinstance(case['days'], list) and len(case['days']) == 2)
        for row, stamp in zip(case['days'], ('2026-12-26', case['day'])):
            keys(row, 'day site ' + ('toolTotal familyTotal paired opens' if focus else 'jobs'))
            require(row['day'] == stamp)
            integer(row['site'], 10)
            if focus:
                for field in ('toolTotal', 'familyTotal'):
                    integer(row[field], 10, row['site'])
                visible(row['paired'], min(row['toolTotal'], row['familyTotal']))
                visible(row['opens'])
                if stamp == case['day']:
                    integer(row['paired'], 1000)
                    require(100 * row['paired'] >= 80 * row['familyTotal'])
            else:
                require(isinstance(row['jobs'], list))
                pending = set(JOBS)
                requests = 0
                for item in row['jobs']:
                    keys(item, 'job requests bytes')
                    require(item['job'] in pending)
                    pending.remove(item['job'])
                    integer(item['requests'], 10)
                    integer(item['bytes'], 0, MAX_BYTES)
                    requests += item['requests']
                require(not pending and requests <= row['site'])


def check_case(case, latest):
    require(isinstance(case, dict))
    slug = case.get('id')
    require(isinstance(slug, str) and slug in DIGESTS)
    # Multi-day studies are stamped with the last UTC observation date.
    require(case.get('day') == slug[:10] and day(case['day']) <= latest)
    raw = json.dumps(case, separators=(',', ':'), ensure_ascii=False, allow_nan=False)
    require(hashlib.sha256(raw.encode()).hexdigest() == DIGESTS[slug])
    if slug[11:] in WATCH:
        check_watch(case, slug[11:])
    elif slug[11:] in STUDIES:
        check_study(case, slug[11:])
    elif slug[11:] in COMPARISONS:
        check_comparison(case, slug[11:])
    elif slug.endswith('-shapbot'):
        keys(case, 'id day steps listedBand outsideBand redirects missing')
        for k in ('redirects', 'missing'):
            integer(case[k], 10)
        band(case['listedBand'], 90)
        band(case['outsideBand'])
        require(case['outsideBand'] == 0 and isinstance(case['steps'], list) and case['steps'])
        minute, count = -1, 0
        for step in case['steps']:
            require(isinstance(step, list) and len(step) == 2)
            integer(step[0], minute + 1, 1439)
            integer(step[1], count + 10, sum(DIRECTORIES['lakeprofiles']))
            minute, count = step
    elif slug.endswith('-perplexitybot'):
        keys(case, 'id day first edges listed unlisted')
        require(isinstance(case['edges'], list) and len(case['edges']) == 594)
        for i, targets in enumerate(case['edges']):
            require(isinstance(targets, list))
            for j in targets:
                integer(j, 0, 593)
            require(len(set(targets)) == len(targets) and i not in targets)
        batches, seen = Counter(), set()
        require(isinstance(case['first'], list) and case['first'])
        for item in case['first']:
            require(isinstance(item, list) and len(item) == 2)
            minute, position = item
            integer(minute, 0, 239)
            integer(position, 0, 593)
            require(position not in seen)
            seen.add(position)
            batches[minute] += 1
        require(min(batches.values()) >= 10 and {0, 593} <= seen)
        for k in ('listed', 'unlisted'):
            integer(case[k], 10, 594)
        require(case['listed'] + case['unlisted'] == len(seen))
    elif slug.endswith('-riverbot'):
        keys(case, 'id day checks median low high regular waves')
        integer(case['checks'], 10)
        integer(case['low'], 1)
        integer(case['high'], case['low'])
        integer(case['median'], case['low'], case['high'])
        integer(case['regular'], 10, case['checks'] - 1)
        require(isinstance(case['waves'], list) and case['waves'])
        previous = -1
        for wave in case['waves']:
            require(isinstance(wave, list) and len(wave) == 3)
            integer(wave[0], previous + 1, 239)
            integer(wave[1], wave[0], 239)
            integer(wave[2], 10)
            previous = wave[1]
    else:
        keys(case, 'id day start series')
        integer(case['start'], 0, 1432)
        require(isinstance(case['series'], list) and len(case['series']) == 2)
        for line in case['series']:
            keys(line, 'family minutes rootBand distinct')
            name(line['family'])
            require(isinstance(line['minutes'], list) and len(line['minutes']) == 8)
            for n in line['minutes']:
                integer(n, 10)
            band(line['rootBand'])
            if line['distinct'] is not None:
                integer(line['distinct'], 10, sum(line['minutes']))
        require({x['family'] for x in case['series']} == {'GPTBot', 'OAI-SearchBot'})


def check(packet, now=None):
    now = now or datetime.now(timezone.utc)
    if isinstance(now, datetime):
        now = now.astimezone(timezone.utc).date()
    latest = now - timedelta(days=2)
    keys(packet, 'version days cases')
    integer(packet['version'], 1, 1)
    for group, key, validate in [('days', 'day', check_day), ('cases', 'id', check_case)]:
        require(isinstance(packet[group], list))
        seen = set()
        for row in packet[group]:
            validate(row, latest)
            require(row[key] not in seen)
            seen.add(row[key])
    return packet


def merge(saved, incoming, now=None):
    now = now or datetime.now(timezone.utc)
    old = check(saved.get('patterns', EMPTY), now)
    new = check(incoming, now)
    merged = {'version': 1}
    for group, key in [('days', 'day'), ('cases', 'id')]:
        by_id = {r[key]: r for r in old[group]}
        for row in new[group]:
            require(by_id.setdefault(row[key], row) == row)
        merged[group] = [by_id[key] for key in sorted(by_id)]
    if merged == EMPTY and 'patterns' not in saved:
        return saved
    return dict(saved, patterns=merged)


def main(check_only):
    path = ROOT / 'web/data/requests.json'
    saved = json.loads(path.read_text())
    result = merge(saved, read(FEED))
    data = result.get('patterns', EMPTY)
    print('Validated pattern days', len(data['days']), 'and reviewed cases', len(data['cases']))
    if not check_only and saved != result:
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
        tmp.replace(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

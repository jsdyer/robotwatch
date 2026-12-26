"""Archive delayed recurrence flags and only the approved public case projections."""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import hashlib
import json

from behaviour import DIRECTORIES
from refresh import ROOT, day, integer, keys, require
from request_history import START, read
from studies import FAMILIES

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/patterns'
EMPTY = dict(version=1, days=[], cases=[])
SPLIT_TOOLS = set(DIRECTORIES) | {'planetpapers', 'importtrail', 'lightkeeper'}
RULES = ('boundary', 'sitemap', 'rhythm', 'split')
# Exact compact JSON digests pin each individually reviewed projection. A future
# detector match can enter the ledger but never generate a case by itself.
DIGESTS = {
    '2026-12-25-shapbot': '911d7dc59959849c641254ccfad7aa5283271185596e572dd712b274ddd1793a',
    '2026-12-26-perplexitybot': 'b8203fffc40072a0eb4ad36685ee027edcd8bfc389b011aceb628211b227bb96',
    '2026-12-26-riverbot': 'febfe543ef84b89c2423384e9936ce36fb63774ecfa91fba6258a7ef3c5b16f7',
    '2026-12-26-planet-papers': '4d08e32182989c4aae5edd775b2d1f692e2bb161f656c87fcb999ceed5b0718a',
}


def band(value, minimum=0):
    integer(value, minimum, 100)
    require(value % 10 == 0)


def name(family):
    require(isinstance(family, str) and family in FAMILIES)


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
        name(family)
        volume, metric = hit['volume'], hit['metric']
        if kind == 'split':
            name(other)
            require(family != other and tool in SPLIT_TOOLS)
            integer(volume, 100)
            band(metric, 30)
        else:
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


def check_case(case, latest):
    require(isinstance(case, dict))
    slug = case.get('id')
    require(isinstance(slug, str) and slug in DIGESTS)
    # Multi-day studies are stamped with the last UTC observation date.
    require(case.get('day') == slug[:10] and day(case['day']) <= latest)
    raw = json.dumps(case, separators=(',', ':'), ensure_ascii=False, allow_nan=False)
    require(hashlib.sha256(raw.encode()).hexdigest() == DIGESTS[slug])
    if slug.endswith('-shapbot'):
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

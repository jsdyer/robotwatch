"""Append only delayed, allowlisted HTTP case summaries. Never import Admin data."""
import json
from datetime import datetime, timedelta, timezone

from patterns import WATCH_FAMILIES
from refresh import EXCLUDED_TOOLS, ROOT, day, integer, keys, require
from request_history import MAX_BYTES, SLUG, START, read

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/http-cases'
REFERENCE = '2026-12-30'


def count(value, maximum):
    integer(value, 0, maximum)
    require(not value or value >= 10)


def check_case(row, last):
    keys(row, 'id day family sampled partial requests missing redirects peak bins top gap reasons')
    stamp, family = row['day'], row['family']
    require(isinstance(stamp, str) and START <= stamp and day(stamp) <= last)
    require(isinstance(family, str) and family in WATCH_FAMILIES)
    require(row['id'] == stamp + '-http-' + family.lower().replace(' ', '-'))
    require(type(row['sampled']) is bool and type(row['partial']) is bool)
    total = row['requests']
    integer(total, 100, MAX_BYTES)
    for key in ('missing', 'redirects', 'peak'):
        if row[key] is not None:
            count(row[key], total)
            count(total - row[key], total)
    missing, redirects = row['missing'] or 0, row['redirects'] or 0
    count(total - missing - redirects, total)
    bins = row['bins']
    if bins is not None:
        require(isinstance(bins, list) and len(bins) == 96)
        for value in bins:
            if value is not None:
                count(value, total)
        count(total - sum(value or 0 for value in bins), total)
    top = row['top']
    if top is not None:
        keys(top, 'tool requests')
        slug = top['tool']
        require(isinstance(slug, str) and len(slug) <= 80 and SLUG.fullmatch(slug)
                and slug not in EXCLUDED_TOOLS)
        integer(top['requests'], 5000, total)
        count(total - top['requests'], total)
    gap = row['gap']
    if gap is not None:
        keys(gap, 'unique paired')
        require(stamp >= REFERENCE)
        # The missing count is in requests. The gap counts distinct record IDs.
        integer(gap['unique'], 100, missing)
        if gap['paired'] is not None:
            count(gap['paired'], gap['unique'])
            count(gap['unique'] - gap['paired'], gap['unique'])
    triggers = [('gap', gap is not None), ('burst', (row['peak'] or 0) >= 2000),
                ('volume', total >= 50000), ('missing', missing >= 1000),
                ('redirects', redirects >= 5000), ('tool', top is not None)]
    require(row['reasons'] and row['reasons'] == [name for name, hit in triggers if hit])


def check(packet, today):
    keys(packet, 'version cases')
    integer(packet['version'], 1, 1)
    require(isinstance(packet['cases'], list))
    seen = set()
    for row in packet['cases']:
        check_case(row, today - timedelta(days=2))
        require(row['id'] not in seen)
        seen.add(row['id'])
    return packet


def merge(saved, incoming, today):
    rows = {}
    for packet in (saved, incoming):
        for item in check(packet, today)['cases']:
            require(rows.setdefault(item['id'], item) == item)
    return dict(version=1, cases=[rows[key] for key in sorted(rows)])


def main(check_only):
    path = ROOT / 'web/data/http-cases.json'
    saved = json.loads(path.read_text())
    result = merge(saved, read(FEED), datetime.now(timezone.utc).date())
    print('Validated automatic HTTP cases', len(result['cases']))
    if not check_only and result != saved:
        temp = path.with_suffix('.tmp')
        temp.write_text(json.dumps(result, separators=(',', ':')) + '\n')
        temp.replace(path)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

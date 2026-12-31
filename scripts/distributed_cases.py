"""Validate and preserve only delayed tool-open summaries from the public feed."""
import argparse
from datetime import datetime, timedelta, timezone
import json

from refresh import EXCLUDED_TOOLS, ROOT, day, integer, keys, require
from request_history import MAX_BYTES, SLUG, START, read

FEED = 'https://coolcode-visitor-api.jeffdyer.workers.dev/public/distributed-cases'
EMPTY = {'version': 1, 'cases': []}


def check(packet, today):
    keys(packet, 'version cases')
    integer(packet['version'], 1, 1)
    require(isinstance(packet['cases'], list))
    stamps = set()
    for row in packet['cases']:
        keys(row, 'day opens networks tools bins')
        stamp, total = row['day'], row['opens']
        require(isinstance(stamp, str) and START <= stamp and day(stamp) <= today - timedelta(days=2))
        require(stamp not in stamps)
        stamps.add(stamp)
        integer(total, 60, MAX_BYTES)
        integer(row['networks'], 30, total)
        require(isinstance(row['bins'], list) and len(row['bins']) == 24)
        require(isinstance(row['tools'], list))
        tools = set()
        by_hour = by_tool = 0
        for value in row['bins']:
            if value is not None:
                integer(value, 0, total)
                require(value == 0 or value >= 10)
                by_hour += value
        for item in row['tools']:
            keys(item, 'tool opens')
            name = item['tool']
            require(isinstance(name, str) and len(name) <= 80 and SLUG.fullmatch(name)
                    and name not in EXCLUDED_TOOLS and name not in tools)
            tools.add(name)
            integer(item['opens'], 10, total)
            by_tool += item['opens']
        # Subtraction must not disclose a group of one through nine opens.
        for visible in (by_hour, by_tool):
            require(visible == total or visible <= total - 10)
        require(by_hour == total or None in row['bins'])
    return packet


def merge(saved, incoming, today):
    rows = {}
    for packet in (saved, incoming):
        for item in check(packet, today)['cases']:
            require(rows.setdefault(item['day'], item) == item)
    return dict(version=1, cases=[rows[stamp] for stamp in sorted(rows)])


def main(check_only):
    # The existing six-hour job commits requests.json, including its companion
    # sections. The build validates and separates each download again.
    path = ROOT / 'web/data/requests.json'
    archive = json.loads(path.read_text())
    saved = archive.get('distributed', EMPTY)
    result = merge(saved, read(FEED), datetime.now(timezone.utc).date())
    print('Validated distributed open cases', len(result['cases']))
    if not check_only and result != saved:
        temp = path.with_suffix('.tmp')
        temp.write_text(json.dumps(dict(archive, distributed=result), ensure_ascii=False, separators=(',', ':')) + '\n')
        temp.replace(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

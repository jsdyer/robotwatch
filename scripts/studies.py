"""Archive delayed crawler study totals. Previously released days are immutable."""
import argparse
from datetime import datetime, timedelta, timezone
import json

from refresh import ROOT, day, integer, keys, require
from request_history import START, TOOL_FAMILIES, read

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/studies'
AIRPORTS = {'listed': 489, 'unlisted': 2880}
CARDS = 24
ORDER = {'forward', 'reverse'}
EMPTY = dict(version=1, cards=CARDS, airport=dict(AIRPORTS, date=START), days=[])
GROUPS = ORDER | {'links', 'map', 'both', 'changing', 'stable', 'html', 'json', 'allowed', 'excluded'}
FAMILIES = (TOOL_FAMILIES - {'CoolCode checks'}) | {'KeenableBot', 'SemrushBot'}


def check_groups(groups, edition):
    # A missing cell may be withheld. Never convert one into an observed zero.
    require(isinstance(groups, dict))
    contexts = set()
    observed = set()
    for name, cell in groups.items():
        require(name in AIRPORTS or (edition is not None and name in GROUPS))
        keys(cell, 'requests distinct order' if name in ORDER else 'requests distinct')
        count = cell['distinct']
        integer(count, 0, AIRPORTS.get(name, CARDS))
        integer(cell['requests'], count)
        require((count == 0 and cell['requests'] == 0) or count >= 10)
        if name in ORDER and cell['order'] is not None:
            require(count >= 10)
            integer(cell['order'], 0, 100)
        context = 'airports' if name in AIRPORTS else 'cards'
        contexts.add(context)
        if count >= 10:
            observed.add(context)
    # A visible airport count cannot justify card zeroes or vice versa.
    require(contexts and contexts == observed)


def check(packet, now=None):
    """Check both rolling and permanent files against the UTC release boundary."""
    if now is None:
        now = datetime.now(timezone.utc)
    if isinstance(now, datetime):
        now = now.astimezone(timezone.utc).date()
    latest = now - timedelta(days=2)
    keys(packet, 'version airport cards days')
    integer(packet['version'], 1, 1)
    integer(packet['cards'], CARDS, CARDS)
    airport = packet['airport']
    keys(airport, 'date listed unlisted')
    require(airport['date'] == START)
    for name, size in AIRPORTS.items():
        integer(airport[name], size, size)
    require(isinstance(packet['days'], list))
    dates = set()
    for row in packet['days']:
        keys(row, 'day sampled partial edition bots')
        stamp = row['day']
        require(isinstance(stamp, str) and day(START) <= day(stamp) <= latest and stamp not in dates)
        dates.add(stamp)
        require(type(row['sampled']) is bool and type(row['partial']) is bool)
        edition = row['edition']
        if edition is not None:
            require(isinstance(edition, str) and day(edition) <= day(stamp))
        require(isinstance(row['bots'], list))
        seen = set()
        for bot in row['bots']:
            keys(bot, 'family groups')
            family = bot['family']
            require(isinstance(family, str) and family in FAMILIES and family not in seen)
            seen.add(family)
            check_groups(bot['groups'], edition)
    return packet


def merge(old, new, now=None):
    """Retain every earlier release, including days outside the rolling window."""
    now = now or datetime.now(timezone.utc)
    check(old, now)
    check(new, now)
    days = {row['day']: row for row in old['days']}
    for row in new['days']:
        require(days.setdefault(row['day'], row) == row)
    return dict(old, days=[days[key] for key in sorted(days)])


def main(check_only):
    path = ROOT / 'web/data/requests.json'
    saved = json.loads(path.read_text())
    old = saved.get('studies', EMPTY)
    result = merge(old, read(FEED))
    days = result['days']
    print('Validated crawler study days', len(days), 'through', days[-1]['day'] if days else None)
    if not check_only and result != old:
        tmp = path.with_suffix('.tmp')
        saved['studies'] = result
        tmp.write_text(json.dumps(saved, ensure_ascii=False, separators=(',', ':')) + '\n')
        tmp.replace(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

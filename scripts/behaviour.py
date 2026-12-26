"""Validate and retain delayed crawler behaviour days and a reviewed case."""
import argparse
from datetime import datetime, timedelta, timezone
import json

import comparison
from refresh import EXCLUDED_TOOLS, ROOT, day, integer, keys, require
from request_history import MAX_BYTES, SLUG, START, read
from studies import FAMILIES

FEED = 'https://coolcode-edge-history.jeffdyer.workers.dev/public/behaviour'
EMPTY = dict(version=1, days=[])
# The two parts of each fixed December 25 directory, in and outside the sitemap.
DIRECTORIES = {'flightweather': (489, 2880), 'gamblingregulatorwatch': (186, 4217),
               'lakeprofiles': (2527, 192)}
FORMATS = {'html', 'json', 'csv', 'xml', 'download', 'other'}
FEEDS = {'latest', 'news', 'notes'}


def partition(values, total):
    """Require both individual and combined visible counts to leave safe residuals."""
    left = total
    for count in values:
        if count is not None:
            integer(count, 0, total)
            require(count not in range(1, 10) and total - count not in range(1, 10))
            left -= count
    require(left == 0 or left >= 10)
    return left


def directory(cell, sizes, previous, limit, elapsed):
    require(isinstance(cell, dict))
    keys(cell, 'listed unlisted distinct hits repeats returning gap' +
         (' medianReturn' if 'medianReturn' in cell else ''))
    distinct = cell['distinct']
    integer(distinct, 10, min(sum(sizes), limit))
    listed, unlisted = cell['listed'], cell['unlisted']
    partition([listed, unlisted], distinct)
    for value, size, other in zip((listed, unlisted), sizes, sizes[::-1]):
        if value is not None:
            require(value <= size and distinct - value <= other)
    if listed is None or unlisted is None:
        require(cell['gap'] is None)
    else:
        require(listed + unlisted == distinct)
        require(cell['gap'] is (listed == 0 and unlisted >= 100))
    if cell['hits'] is None:
        require(cell['repeats'] is None)
    else:
        integer(cell['hits'], distinct, limit)
        partition([distinct, cell['repeats']], cell['hits'])
        require(cell['repeats'] == cell['hits'] - distinct)
    require(previous or cell['returning'] is None)
    partition([cell['returning']], distinct)
    if cell.get('medianReturn') is not None:
        integer(cell['medianReturn'], 1, elapsed)
    return cell['hits'] if cell['hits'] is not None else distinct


def check_bot(bot, previous, elapsed):
    require(isinstance(bot, dict))
    keys(bot, 'family requests bytes redirects success formats directories feeds' +
         (' redirectBand' if 'redirectBand' in bot else ''))
    require(isinstance(bot['family'], str) and bot['family'] in FAMILIES)
    requests, success = bot['requests'], bot['success']
    integer(requests, 10)
    integer(bot['bytes'], 0, MAX_BYTES)
    partition([bot['redirects'], success], requests)
    if 'redirectBand' in bot:
        integer(bot['redirectBand'], 0, 9)
        require(requests >= 1000 and success is not None and bot['redirects'] is None)
        # Knowing this band must leave all nine small residuals possible.
        remaining = requests - success
        require(remaining >= 19 and
                (remaining - 9) * 10 // requests == bot['redirectBand'] == (remaining - 1) * 10 // requests)
    formats = bot['formats']
    require(isinstance(formats, dict) and formats.keys() <= FORMATS)
    if success is None:
        require(not formats)
    else:
        require(None not in formats.values())
        remainder = partition(formats.values(), success)
        require(not remainder or formats.keys() != FORMATS)
    limit = requests - (bot['redirects'] or 0) if success is None else success
    directories = bot['directories']
    require(isinstance(directories, dict) and directories.keys() <= DIRECTORIES.keys())
    reached = sum(directory(cell, DIRECTORIES[name], previous, limit, elapsed)
                  for name, cell in directories.items())
    require(reached <= limit)
    feeds = bot['feeds']
    require(isinstance(feeds, dict) and feeds.keys() <= FEEDS)
    total = 0
    for feed in feeds.values():
        require(isinstance(feed, dict))
        keys(feed, 'checks median bins' + (' groups' if 'groups' in feed else ''))
        integer(feed['checks'], 10, requests)
        total += feed['checks']
        bins = feed['bins']
        require(isinstance(bins, list) and len(bins) == 24)
        require(not partition(bins, feed['checks']) or None in bins)
        if 'groups' in feed:
            groups = feed['groups']
            require(not any(bins) and isinstance(groups, list) and len(groups) == 6)
            remainder = partition(groups, feed['checks'])
            # Four published zero hours cannot account for any hidden checks.
            possible = [None in bins[i*4:i*4+4] for i in range(6)]
            require(all(not n or active for n, active in zip(groups, possible)))
            require(not remainder or any(n is None and active for n, active in zip(groups, possible)))
        if feed['median'] is not None:
            integer(feed['median'], 1, 1439)
    require(reached + total <= requests)
    return limit


def check_races(races, stamp, limits):
    require(isinstance(races, list))
    seen = set()
    starts = {}
    fmt = '%Y-%m-%dT%H:%M:00.000Z'
    for race in races:
        keys(race, 'tool family since minutes')
        tool, family = race['tool'], race['family']
        require(isinstance(tool, str) and len(tool) <= 80 and SLUG.fullmatch(tool)
                and tool not in EXCLUDED_TOOLS)
        require(isinstance(family, str) and family in limits and (tool, family) not in seen)
        seen.add((tool, family))
        # Every qualifying tool requires ten successful GETs from this name.
        limits[family] -= 10
        require(limits[family] >= 0 and isinstance(race['since'], str))
        start = datetime.strptime(race['since'], fmt)
        require(start.strftime(fmt) == race['since'] and day(START) <= start.date() <= stamp)
        require(starts.setdefault(tool, start) == start)
        integer(race['minutes'], 0, (stamp - start.date()).days * 1440 + 1439)
        require((start + timedelta(minutes=race['minutes'])).date() == stamp)


def check(packet, now=None):
    """The same strict release check applies to new feeds and local rebuilds."""
    if now is None:
        now = datetime.now(timezone.utc)
    if isinstance(now, datetime):
        now = now.astimezone(timezone.utc).date()
    latest = now - timedelta(days=2)
    keys(packet, 'version days')
    integer(packet['version'], 1, 1)
    require(isinstance(packet['days'], list))
    seen = set()
    for row in packet['days']:
        keys(row, 'day sampled partial previous bots races')
        require(isinstance(row['day'], str))
        stamp = day(row['day'])
        require(day(START) <= stamp <= latest and stamp not in seen)
        seen.add(stamp)
        require(all(type(row[k]) is bool for k in ('sampled', 'partial', 'previous')))
        require(isinstance(row['bots'], list))
        limits = {}
        elapsed = (stamp - day(START)).days * 1440 + 1439
        for bot in row['bots']:
            limit = check_bot(bot, row['previous'], elapsed)
            require(bot['family'] not in limits)
            limits[bot['family']] = limit
        check_races(row['races'], stamp, limits)
    return packet


def merge(saved, incoming, now=None):
    """Keep earlier releases and reject conflicting replacements, even after roll-off."""
    now = now or datetime.now(timezone.utc)
    keys(incoming, 'version days comparison')
    old = check(saved.get('behaviour', EMPTY), now)
    new = check(dict(version=incoming['version'], days=incoming['days']), now)
    days = {row['day']: row for row in old['days']}
    for row in new['days']:
        require(days.setdefault(row['day'], row) == row)
    updated = saved.copy()
    if days:
        updated['behaviour'] = dict(version=1, days=[days[key] for key in sorted(days)])
    if 'comparison' in saved:
        comparison.check(saved['comparison'], now)
    if incoming['comparison'] is not None:
        case = comparison.check(incoming['comparison'], now)
        require(updated.setdefault('comparison', case) == case)
    return updated


def main(check_only):
    path = ROOT / 'web/data/requests.json'
    saved = json.loads(path.read_text())
    result = merge(saved, read(FEED))
    days = result.get('behaviour', EMPTY)['days']
    print('Validated crawler behaviour days', len(days), 'through', days[-1]['day'] if days else None)
    if not check_only and result != saved:
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
        tmp.replace(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

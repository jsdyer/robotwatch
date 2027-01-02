"""Archive delayed network discrepancies without importing private requests."""
from datetime import date, datetime, timedelta, timezone
import argparse
import json

from refresh import ROOT, NETWORK_FAMILIES, day, integer, keys, require
from request_history import read

FEED = 'https://api.coolcode.ca/public/bot-claims'
FIRST = date(2027, 1, 2)
EMPTY = {'version': 1, 'days': []}
PRODUCTS = frozenset("""
Googlebot Googlebot-Image Googlebot-Video GoogleOther GoogleOther-Image GoogleOther-Video
Google-InspectionTool Google-CloudVertexBot AdsBot-Google AdsBot-Google-Mobile Mediapartners-Google
Storebot-Google Google-Safety Bingbot Applebot Amazonbot Amzn-SearchBot Amzn-User CCBot
DuckDuckBot DuckAssistBot GPTBot OAI-SearchBot OAI-AdsBot ChatGPT-User ClaudeBot Claude-SearchBot
Claude-User PerplexityBot Perplexity-User
""".split())


def check(packet, today):
    keys(packet, 'version days')
    integer(packet['version'], 1, 1)
    require(isinstance(packet['days'], list))
    seen = set()
    for row in packet['days']:
        keys(row, 'day cases')
        stamp = row['day']
        require(isinstance(stamp, str) and FIRST <= day(stamp) <= today - timedelta(days=2))
        require(stamp not in seen and isinstance(row['cases'], list) and 0 < len(row['cases']) <= len(PRODUCTS))
        seen.add(stamp)
        names = set()
        for case in row['cases']:
            keys(case, 'source bot outside settings')
            bot, n, settings = case['bot'], case['outside'], case['settings']
            require(case['source'] == 'worker' and isinstance(bot, str) and bot in PRODUCTS and bot not in names)
            names.add(bot)
            integer(n, 10)
            if settings is not None:
                integer(settings, 0, n)
                require(all(value == 0 or value >= 10 for value in (settings, n-settings)))
    return packet


def merge(saved, incoming, today):
    days = {}
    for packet in (saved, incoming):
        for row in check(packet, today)['days']:
            require(days.setdefault(row['day'], row) == row)
    return dict(version=1, days=[days[stamp] for stamp in sorted(days)])


def publication(packet, browser_rows, today):
    """Browser rows have already passed refresh.validate including small residuals.
    Never add the two sources, infer a suppressed count, or turn an absent day into zero.
    """
    groups = {r['day']: list(r['cases']) for r in check(packet, today)['days']}
    for row in browser_rows:
        n = row.get('network', {}).get('outside', 0)
        if not n or day(row['day']) > today - timedelta(days=2):
            continue
        integer(n, 10)
        require(row['family'] in NETWORK_FAMILIES)
        cases = groups.setdefault(row['day'], [])
        require(not any(x['source'] == 'browser' and x['bot'] == row['family'] for x in cases))
        cases.append(dict(source='browser', bot=row['family'], outside=n, settings=None))
    return dict(version=1, days=[dict(day=stamp, cases=groups[stamp]) for stamp in sorted(groups)])


def main(check_only):
    path = ROOT / 'web/data/requests.json'
    archive = json.loads(path.read_text())
    saved = archive.get('botClaims', EMPTY)
    result = merge(saved, read(FEED), datetime.now(timezone.utc).date())
    print('Validated delayed bot discrepancy dates', len(result['days']))
    if not check_only and result != saved:
        temp = path.with_suffix('.tmp')
        temp.write_text(json.dumps(dict(archive, botClaims=result), ensure_ascii=False, separators=(',', ':')) + '\n')
        temp.replace(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

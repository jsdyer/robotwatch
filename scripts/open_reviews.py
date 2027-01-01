"""Preserve delayed public counter reviews. No access to the private database."""
import argparse
from datetime import datetime, timedelta, timezone
import json

from refresh import ROOT, day, integer, keys, require
from request_history import MAX_BYTES, read

FEED = 'https://coolcode-visitor-api.jeffdyer.workers.dev/public/open-reviews'
EMPTY = {'version': 1, 'days': []}


def check(packet, today):
    keys(packet, 'version days')
    integer(packet['version'], 1, 1)
    require(isinstance(packet['days'], list))
    seen = set()
    cutoff = today - timedelta(days=2)
    for row in packet['days']:
        keys(row, 'day eligible short distributed kept')
        stamp, total, kept = row['day'], row['eligible'], row['kept']
        require(isinstance(stamp, str) and day(stamp) <= cutoff and stamp not in seen)
        seen.add(stamp)
        integer(total, 10, MAX_BYTES)
        integer(kept, 0, total)
        removed = total - kept
        require(all(n == 0 or n >= 10 for n in (kept, removed)))
        split = row['short'], row['distributed']
        # Suppress both reasons together. Dropping only one reveals the other.
        if split == (None, None):
            require(removed >= 10)
        else:
            for n in split:
                integer(n, 0, removed)
                require(n == 0 or n >= 10)
            require(sum(split) == removed)
    return packet


def merge(saved, incoming, today):
    rows = {}
    for packet in (saved, incoming):
        for row in check(packet, today)['days']:
            require(rows.setdefault(row['day'], row) == row)
    return dict(version=1, days=[rows[stamp] for stamp in sorted(rows)])


def main(check_only):
    path = ROOT / 'web/data/requests.json'
    archive = json.loads(path.read_text())
    saved = archive.get('openReviews', EMPTY)
    result = merge(saved, read(FEED), datetime.now(timezone.utc).date())
    print('Validated delayed counter reviews', len(result['days']))
    if not check_only and result != saved:
        temp = path.with_suffix('.tmp')
        temp.write_text(json.dumps(dict(archive, openReviews=result), ensure_ascii=False, separators=(',', ':')) + '\n')
        temp.replace(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

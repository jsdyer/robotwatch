"""Refresh only the CCBot publisher's reference ranges for the counter.

This optional Pages build step has no access to events or the archive. It uses
the list's real download time and never repackages a stale file as fresh.
"""
from datetime import datetime, timezone
import ipaddress
import json
from pathlib import Path
from urllib.request import Request, urlopen

SOURCE = 'https://index.commoncrawl.org/ccbot.json'
OUT = Path(__file__).resolve().parents[1] / 'dist' / 'reference' / 'ccbot.json'


def prepare(data, minute):
    edition = data['creationTime']
    stamp = datetime.fromisoformat(edition.replace('Z', '+00:00'))
    if stamp.year < 2000 or len(edition) > 45:
        raise ValueError('Invalid edition')
    rows = data['prefixes']
    if not isinstance(rows, list) or not 1 <= len(rows) <= 4096:
        raise ValueError('Invalid list size')
    addresses = set()
    for row in rows:
        if not isinstance(row, dict) or len(row) != 1:
            raise ValueError('Invalid publisher record')
        key, value = next(iter(row.items()))
        net = ipaddress.ip_network(value, strict=True)
        if (not isinstance(value, str) or '/' not in value or key != f'ipv{net.version}Prefix'
                or not net.is_global or net.prefixlen < (8 if net.version == 4 else 16)):
            raise ValueError('Invalid network')
        addresses.add(net)
    if {n.version for n in addresses} != {4, 6}:
        raise ValueError('Incomplete list')
    return dict(source=SOURCE, fetched=minute, creationTime=edition,
                prefixes=[{f'ipv{n.version}Prefix': str(n)} for n in sorted(addresses, key=lambda n: (n.version,n))])


def update():
    with urlopen(Request(SOURCE, headers={'Accept':'application/json',
            'User-Agent':'CoolCode Robot Watch (+https://coolcode.ca/robotwatch/)'}),timeout=15) as response:
        if response.url != SOURCE or response.status != 200:
            raise ValueError('Unexpected response')
        data = json.loads(response.read(512000))
    result = prepare(data, int(datetime.now(timezone.utc).timestamp()//60))
    OUT.parent.mkdir(parents=True,exist_ok=True)
    OUT.write_text(json.dumps(result, separators=(',',':'))+'\n')
    print('Validated public CCBot reference with',len(result['prefixes']),'networks')


if __name__ == '__main__':
    try:
        update()
    except (ValueError, TypeError, KeyError, OSError, AttributeError):
        print('::warning::Official CCBot list unavailable. The counter will honour the last successful download time.')

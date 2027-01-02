"""Record only how a verified TLS certificate covered each of two CoolCode hosts."""
import argparse
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import socket
import ssl
from tempfile import TemporaryDirectory

from refresh import ROOT, day, integer, keys, require

FIRST = date(2027, 1, 2)
LAST = date(2027, 4, 1)
HOSTS = {'www': 'www.coolcode.ca', 'api': 'api.coolcode.ca'}
EMPTY = {'version': 1, 'days': []}


def utc_today():
    return datetime.now(timezone.utc).date()


def check(packet, today):
    """Validate the entire source, including observations still awaiting release."""
    keys(packet, 'version days')
    integer(packet['version'], 1, 1)
    rows = packet['days']
    require(isinstance(rows, list) and len(rows) <= (LAST - FIRST).days + 1)
    previous = ''
    for row in rows:
        keys(row, 'day www api')
        stamp = row['day']
        require(isinstance(stamp, str) and previous < stamp and FIRST <= day(stamp) <= min(today, LAST))
        previous = stamp
        for field in HOSTS:
            require(row[field] in (None, 'exact', 'wildcard', 'both'))
    return packet


def publication(packet, today):
    cutoff = (today - timedelta(days=2)).isoformat()
    return dict(version=1, days=[dict(row) for row in check(packet, today)['days']
                                 if row['day'] <= cutoff])


def sample(host):
    """Verify with the system trust store and SNI. Send no application data."""
    require(host in HOSTS.values())
    try:
        context = ssl.create_default_context()
        with socket.create_connection((host, 443), timeout=8) as connection:
            with context.wrap_socket(connection, server_hostname=host) as tls:
                certificate = tls.getpeercert()
                names = {value.lower() for kind, value in ((certificate or {}).get('subjectAltName') or ())
                         if kind == 'DNS' and isinstance(value, str)}
    except (OSError, ValueError):
        return None
    exact, wildcard = host in names, '*.coolcode.ca' in names
    if exact and wildcard:
        return 'both'
    if exact:
        return 'exact'
    if wildcard:
        return 'wildcard'
    return None


def main(check_only):
    path = ROOT / 'web/data/requests.json'
    archive = json.loads(path.read_text(encoding='utf-8'))
    today = utc_today()
    saved = check(archive.get('certificateWatch', EMPTY), today)
    if check_only or not FIRST <= today <= LAST:
        print('Validated certificate observations', len(saved['days']))
        return

    rows = [dict(row) for row in saved['days']]
    stamp = today.isoformat()
    if not rows or rows[-1]['day'] != stamp:
        rows.append(dict(day=stamp, www=None, api=None))
    # A failed observation stays null. Only today's missing fields may be retried.
    for field, host in HOSTS.items():
        if rows[-1][field] is None:
            value = sample(host)
            if utc_today() != today:
                break  # A handshake spanning midnight cannot be assigned to the earlier day.
            rows[-1][field] = value
    result = check(dict(version=1, days=rows), today)
    if result != saved:
        archive['certificateWatch'] = result
        with TemporaryDirectory(dir=path.parent) as folder:
            temp = Path(folder) / path.name
            temp.write_text(json.dumps(archive, ensure_ascii=False, separators=(',', ':')) + '\n',
                            encoding='utf-8')
            temp.replace(path)
    print('Validated certificate observations', len(rows))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-only', action='store_true')
    main(parser.parse_args().check_only)

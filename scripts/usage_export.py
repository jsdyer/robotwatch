"""Validate delayed, aggregate-only activity and export UTC clocks and daily resource shares."""
import csv
from refresh import day, integer, keys, require

MAX_INTEGER = 2**53 - 1
CHECKS_START = '2027-01-02'
PERCENTAGES = ('reads', 'writes', 'calls')


def check_allowance(panel):
    """Metrics are tenths of a percent. They can exceed a daily reference."""
    keys(panel, 'version reads writes calls')
    integer(panel['version'], 1, 1)
    require(any(panel.get(k) is not None for k in PERCENTAGES))
    for k in PERCENTAGES:
        if panel.get(k) is not None:
            integer(panel[k], 0, MAX_INTEGER)


def _safe(n):
    integer(n, 0, MAX_INTEGER)
    require(n == 0 or n >= 10)


def _hours(values):
    require(isinstance(values, list) and len(values) == 24)
    for n in values:
        if n is not None:
            _safe(n)


def check_grid(packet):
    """Apply the same count, residual and whole-day safeguards as the edge projection."""
    if 'timeGrid' not in packet:
        return
    g = packet['timeGrid']
    keys(g, 'version sampled total bytes namedTotal namedBytes checkTotal checkBytes requests named checks')
    integer(g['version'], 1, 1)
    require(type(g['sampled']) is bool and g['sampled'] is packet.get('sampled'))
    require(packet.get('partial') is False and isinstance(packet.get('day'), str))
    require(day(packet['day']) >= day('2026-12-26'))
    require(isinstance(packet.get('bots'), list))
    known = known_bytes = 0
    checks = None
    for bot in packet['bots']:
        require(isinstance(bot, dict))
        integer(bot.get('requests'), 10, MAX_INTEGER)
        integer(bot.get('bytes'), 0, MAX_INTEGER)
        known += bot['requests']
        known_bytes += bot['bytes']
        if bot.get('family') == 'CoolCode checks':
            require(checks is None)
            checks = bot
    total, size = g['total'], g['bytes']
    labelled, labelled_bytes = g['namedTotal'], g['namedBytes']
    own, own_bytes = g['checkTotal'], g['checkBytes']
    _safe(total)
    _safe(total - known)
    integer(size, known_bytes, MAX_INTEGER)
    if checks is None:
        require(own is None and own_bytes is None)
    else:
        integer(own, checks['requests'], checks['requests'])
        integer(own_bytes, checks['bytes'], checks['bytes'])
    if labelled is None:
        require(labelled_bytes is None)
    else:
        _safe(labelled)
        _safe(total - labelled)
        _safe(labelled - known)
        integer(labelled_bytes, known_bytes, size)
        require(labelled != known or labelled_bytes == known_bytes)
        require(labelled != total or labelled_bytes == size)

    requests, named, jobs = g['requests'], g['named'], g['checks']
    _hours(requests)
    _hours(named)
    if jobs is not None:
        require(own is not None and packet['day'] >= CHECKS_START)
        _hours(jobs)
    # Each missing subset has its own denominator. Only compare like-for-like
    # published hours, including against the separate public family totals.
    shown = paired = part = paired_named = shown_own = 0
    for i, (t, n) in enumerate(zip(requests, named)):
        c = jobs[i] if jobs is not None else None
        if t is not None:
            shown += t
        if n is not None:
            require(t is not None)
            _safe(t - n)
            paired += t
            part += n
        if c is not None:
            require(n is not None)
            _safe(n - c)
            paired_named += n
            shown_own += c
    _safe(total - shown)
    require(None in requests or shown == total)
    for rest in (total - paired, part, paired - part, abs(known - part), total - known - (paired - part)):
        _safe(rest)
    if labelled is None:
        require(paired < total)
    else:
        _safe(labelled - part)
        _safe(total - labelled - (paired - part))
    require(None in named or labelled == part)
    if jobs is not None:
        _safe(own - shown_own)
        require(None in jobs or shown_own == own)
        _safe(abs(known - own - (paired_named - shown_own)))
        if labelled is not None:
            _safe(labelled - own - (paired_named - shown_own))


def _metrics(total, named, checks):
    def excluding(value):
        return None if value is None or checks is None else value - checks
    return [total, named, checks, excluding(total), excluding(named)]


def _published(rows):
    """Sum only a nonempty set of published groups with this metric on every row."""
    def subtotal(field):
        if not rows or any(row.get(field) is None for row in rows):
            return None
        return sum(row[field] for row in rows)
    return [subtotal('requests'), subtotal('bytes')]


def _percent(value):
    return None if value is None else f'{value // 10}.{value % 10}'


def export_usage(directory, requests):
    """Keep observed zeroes numeric. Missing measurements remain empty in both exports."""
    with (directory / 'activity-clock.csv').open('w', encoding='utf-8', newline='') as hours, \
            (directory / 'allowance.csv').open('w', encoding='utf-8', newline='') as days:
        clock = csv.writer(hours, lineterminator='\n')
        daily = csv.writer(days, lineterminator='\n')
        counts = ['requests', 'named_requests', 'check_requests', 'requests_excluding_checks',
                  'named_excluding_checks']
        clock.writerow(['version', 'utc_day', 'hour_utc', 'http_sampled', 'hourly_checks_available', *counts])
        daily.writerow(['version', 'utc_day', 'http_partial', 'http_sampled', 'grid_available',
                        'hourly_checks_available', *counts, 'response_bytes', 'named_bytes', 'check_bytes',
                        'response_bytes_excluding_checks', 'named_bytes_excluding_checks',
                        'published_family_requests', 'published_family_bytes',
                        'published_external_requests', 'published_external_bytes',
                        'd1_reads_pct', 'd1_writes_pct', 'worker_calls_pct', 'd1_source'])
        for packet in sorted(requests['days'], key=lambda row: row['day']):
            check_grid(packet)
            if 'allowance' in packet:
                check_allowance(packet['allowance'])
            panel = packet.get('allowance', {})
            database = 'reporting' if packet['day'] < '2027-01-03' else 'emergency'
            if panel.get('reads') is None and panel.get('writes') is None:
                database = None
            grid = packet.get('timeGrid', {})
            prefix = [1, packet['day']]
            sampled = int(packet['sampled'])
            jobs = grid.get('checks')
            available = int(jobs is not None)
            bots = packet['bots']
            daily.writerow([*prefix, int(packet['partial']), sampled, int(bool(grid)), available,
                            *_metrics(grid.get('total'), grid.get('namedTotal'), grid.get('checkTotal')),
                            *_metrics(grid.get('bytes'), grid.get('namedBytes'), grid.get('checkBytes')),
                            *_published(bots),
                            *_published([b for b in bots if b['family'] != 'CoolCode checks']),
                            *(_percent(panel[k]) if panel else None for k in PERCENTAGES), database])
            if grid:
                for i, (total, named) in enumerate(zip(grid['requests'], grid['named'])):
                    clock.writerow([*prefix, f'{i:02d}', sampled, available,
                                    *_metrics(total, named, jobs[i] if jobs is not None else None)])

"""Export only published aggregate counts from the checked HTTP archive."""
import csv
from request_history import PROBE_SLOTS, probe_slots


KINDS = ('config', 'backup', 'repository', 'cms', 'admin', 'hidden')


def export_probes(directory, requests):
    """Use this panel's own sampling and coverage flags, independent of crawler totals."""
    with (directory / 'probe-watch.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['version', 'utc_day', 'response_partial', 'response_sampled',
                         'error_responses', *(kind + '_404' for kind in KINDS)])
        for packet in sorted(requests['days'], key=lambda row: row['day']):
            panel = packet.get('responses')
            counts = {item['kind']: item['events'] for item in panel['kinds']} if panel else {}
            # An omitted category can be withheld. Never assign the residual or a zero.
            writer.writerow([1, packet['day'],
                             int(panel['partial']) if panel else None,
                             int(panel['sampled']) if panel else None,
                             panel['events'] if panel else None,
                             *(counts.get(kind) for kind in KINDS)])
    export_patterns(directory, requests)
    export_ports(directory, requests)


def export_ports(directory, requests):
    """One aggregate row per published block. Both dates are inclusive."""
    with (directory / 'probe-ports.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['version', 'start_utc', 'end_day_utc', 'sampled',
                         'requests', 'distinct', 'peak_distinct'])
        for packet in sorted(requests['days'], key=lambda row: row['day']):
            if 'portWindow' in packet:
                panel = packet['portWindow']
                writer.writerow([panel['version'], panel['start'], packet['day'], int(panel['sampled']),
                                 panel['requests'], panel['distinct'], panel['peakDistinct']])


def export_patterns(directory, requests):
    """Keep request matches distinct from the historical response-only series."""
    with (directory / 'probe-patterns.csv').open('w', encoding='utf-8', newline='') as patterns, \
            (directory / 'probe-intervals.csv').open('w', encoding='utf-8', newline='') as intervals:
        groups = csv.writer(patterns, lineterminator='\n')
        bins = csv.writer(intervals, lineterminator='\n')
        groups.writerow(['version', 'utc_day', 'sampled', 'covered_slots', 'kind', 'matches', 'missing_404'])
        bins.writerow(['version', 'utc_day', 'sampled', 'slot', 'start_utc', 'covered', 'matches'])
        for packet in sorted(requests['days'], key=lambda row: row['day']):
            if 'probes' not in packet:
                continue
            panel = packet['probes']
            prefix = [panel['version'], packet['day'], int(panel['sampled'])]
            slots = probe_slots(panel)
            groups.writerow([*prefix, len(slots), 'all', panel['matches'], panel['missing']])
            for row in panel['groups']:
                groups.writerow([*prefix, len(slots), row['kind'], row['matches'], row['missing']])
            totals = dict(panel['bins'])
            for slot in range(PROBE_SLOTS):
                hour, minute = divmod(slot * 5, 60)
                bins.writerow([*prefix, slot, f'{hour:02}:{minute:02}', int(slot in slots), totals.get(slot)])

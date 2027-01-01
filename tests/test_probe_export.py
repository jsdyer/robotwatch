import csv
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from datetime import date

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build import ROOT, build
from probe_export import export_probes
from request_history import check


class ProbeExportTests(unittest.TestCase):
    def test_missing_report_suppressed_total_zero_and_partial_estimate(self):
        def packet(stamp, **fields):
            return dict(day=stamp, bots=[], partial=False, sampled=False, **fields)

        source = dict(start='2026-12-25', through='2026-12-28', names={}, days=[
            packet('2026-12-28', responses=dict(partial=True, sampled=True, events=100, kinds=[
                dict(kind='admin', events=12), dict(kind='config', events=18),
                dict(kind='client', events=60)])),
            packet('2026-12-26', responses=dict(partial=False, sampled=True, events=None, kinds=[])),
            packet('2026-12-27', responses=dict(partial=False, sampled=False, events=0, kinds=[])),
            packet('2026-12-25'),
        ])
        check(source, date(2026, 12, 28), stored=True)
        with tempfile.TemporaryDirectory() as temp:
            export_probes(Path(temp), source)
            with (Path(temp) / 'probe-watch.csv').open(encoding='utf-8', newline='') as stream:
                self.assertEqual(list(csv.reader(stream)), [
                    ['version', 'utc_day', 'response_partial', 'response_sampled', 'error_responses',
                     'config_404', 'backup_404', 'repository_404', 'cms_404', 'admin_404', 'hidden_404'],
                    ['1', '2026-12-25', '', '', '', '', '', '', '', '', ''],
                    ['1', '2026-12-26', '0', '1', '', '', '', '', '', '', ''],
                    ['1', '2026-12-27', '0', '0', '0', '', '', '', '', '', ''],
                    ['1', '2026-12-28', '1', '1', '100', '18', '', '', '', '12', ''],
                ])

    def test_built_csv_matches_released_days(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            shutil.copytree(ROOT / 'web', root / 'web')
            for name in ('tool.json', 'README.md'):
                shutil.copyfile(ROOT / name, root / name)
            build(root)
            data = root / 'dist/data'
            source = json.loads((data / 'requests.json').read_text(encoding='utf-8'))
            with (data / 'probe-watch.csv').open(encoding='utf-8', newline='') as stream:
                rows = list(csv.DictReader(stream))
            self.assertEqual([row['utc_day'] for row in rows], sorted(d['day'] for d in source['days']))
            released = {d['day']: d.get('responses', {}) for d in source['days']}
            for row in rows:
                panel = released[row['utc_day']]
                self.assertEqual(row['error_responses'],
                                 '' if panel.get('events') is None else str(panel['events']))
                counts = {entry['kind']: str(entry['events']) for entry in panel.get('kinds', [])}
                for key in ('config', 'backup', 'repository', 'cms', 'admin', 'hidden'):
                    self.assertEqual(row[key + '_404'], counts.get(key, ''))

    def test_new_exports_distinguish_coverage_from_publication(self):
        packet = dict(day='2027-01-01', bots=[], partial=False, sampled=False)
        source = dict(start='2026-12-25', through=packet['day'], names={}, days=[packet])
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)

            def read_csv(name):
                with (root / name).open(encoding='utf-8', newline='') as stream:
                    return list(csv.reader(stream))

            export_probes(root, source)
            group_header = ['version', 'utc_day', 'sampled', 'covered_slots', 'kind', 'matches', 'missing_404']
            slot_header = ['version', 'utc_day', 'sampled', 'slot', 'start_utc', 'covered', 'matches']
            self.assertEqual(read_csv('probe-patterns.csv'), [group_header])
            self.assertEqual(read_csv('probe-intervals.csv'), [slot_header])
            self.assertEqual(read_csv('probe-ports.csv'), [
                ['version', 'start_utc', 'end_day_utc', 'sampled', 'requests', 'distinct', 'peak_distinct']])
            packet['probes'] = dict(version=1, sampled=True, coverage=[[1, 3], [287, 288]],
                                    matches=50, missing=20, bins=[[1, 0], [287, 40]],
                                    groups=[dict(kind='vendor', matches=25, missing=None)])
            check(source, date(2027, 1, 1), stored=True)
            export_probes(root, source)
            prefix = ['1', '2027-01-01', '1']
            self.assertEqual(read_csv('probe-patterns.csv'), [
                group_header, [*prefix, '3', 'all', '50', '20'], [*prefix, '3', 'vendor', '25', '']])
            header, *slots = read_csv('probe-intervals.csv')
            self.assertEqual(header, slot_header)
            self.assertEqual(len(slots), 288)
            self.assertEqual(slots[0], [*prefix, '0', '00:00', '0', ''])
            self.assertEqual(slots[1], [*prefix, '1', '00:05', '1', '0'])
            self.assertEqual(slots[2], [*prefix, '2', '00:10', '1', ''])
            self.assertEqual(slots[287], [*prefix, '287', '23:55', '1', '40'])

    def test_port_export_preserves_suppression_and_explicit_zero(self):
        def block(start, end, total, distinct, peak):
            return dict(day=end, partial=False, sampled=True, bots=[],
                        portWindow=dict(version=1, start=start, sampled=False,
                                        requests=total, distinct=distinct, peakDistinct=peak))

        source = dict(start='2026-12-25', through='2027-01-09', names={}, days=[
            block('2027-01-05', '2027-01-09', 10, 1, 1),
            block('2026-12-26', '2026-12-30', None, None, None),
            block('2026-12-31', '2027-01-04', 0, 0, 0),
        ])
        check(source, date(2027, 1, 9), stored=True)
        with tempfile.TemporaryDirectory() as temp:
            export_probes(Path(temp), source)
            with (Path(temp) / 'probe-ports.csv').open(encoding='utf-8', newline='') as stream:
                self.assertEqual(list(csv.reader(stream))[1:], [
                    ['1', '2026-12-26', '2026-12-30', '0', '', '', ''],
                    ['1', '2026-12-31', '2027-01-04', '0', '0', '0', '0'],
                    ['1', '2027-01-05', '2027-01-09', '0', '10', '1', '1'],
                ])

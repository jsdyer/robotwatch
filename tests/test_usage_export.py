from copy import deepcopy
import csv
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from usage_export import check_allowance, check_grid, export_usage


def fixture():
    return dict(day='2027-01-02', sampled=True, partial=False,
                bots=[dict(family='GPTBot', requests=640, bytes=2000),
                      dict(family='CoolCode checks', requests=320, bytes=1100)],
                allowance=dict(version=1, reads=1283, writes=None, calls=0),
                timeGrid=dict(version=1, sampled=True, total=1920, bytes=5000,
                              namedTotal=960, namedBytes=3100, checkTotal=320, checkBytes=1100,
                              requests=[120] * 16 + [0] * 8, named=[60] * 16 + [0] * 8,
                              checks=[20] * 16 + [0] * 8))


def exported(*packets):
    def read(name):
        with (root / name).open(encoding='utf-8', newline='') as stream:
            return list(csv.DictReader(stream))
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        export_usage(root, {'days': list(packets)})
        return read('activity-clock.csv'), read('allowance.csv')


class UsageTests(unittest.TestCase):
    def test_database_source_tracks_utc_boundary_and_missing_data(self):
        _, rows = exported(fixture(), dict(fixture(), day='2027-01-03'),
                           dict(fixture(), day='2027-01-04',
                                allowance=dict(version=1, reads=None, writes=None, calls=20)))
        self.assertEqual([row['d1_source'] for row in rows], ['reporting', 'emergency', ''])

    def test_strict_allowance_preserves_over_reference_and_missing_component(self):
        allowance = fixture()['allowance']
        check_allowance(allowance)
        for change in [dict(unknown=210),dict(version=True),dict(version=2),dict(calls=True),
                       dict(reads='10'),dict(reads=-1),dict(calls=2**53),dict(writes=0.5),
                       dict(reads=None,calls=None)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                check_allowance(dict(allowance, **change))
        del allowance['writes']
        with self.assertRaises(ValueError):
            check_allowance(allowance)

    def test_reject_impossible_coverage_and_private_fields(self):
        packet = fixture()
        check_grid(packet)
        for change in [dict(partial=True),dict(sampled=False),dict(day='2027-01-01'),dict(bots=[])]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                check_grid(dict(packet, **change))
        panel = packet['timeGrid']
        for change in [dict(unreviewed='client'),dict(total=True),dict(version=True),dict(sampled=1),
                       dict(checkTotal=300),dict(checkBytes=100),dict(namedBytes=3000),dict(namedTotal=None),
                       dict(namedTotal=965),dict(requests=[120]*23),dict(named=[60]*24),
                       dict(checks=[22]*16+[0]*8),dict(requests=[119]+panel['requests'][1:]),
                       dict(named=[None]+panel['named'][1:]),dict(checks=[15,24]+panel['checks'][2:]),
                       dict(requests=[True]+panel['requests'][1:]),dict(bytes=2**53)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                check_grid(dict(packet, timeGrid=dict(panel, **change)))

    def test_protect_small_residuals_even_if_daily_count_is_withheld(self):
        packet = fixture()
        g = packet['timeGrid']
        g.update(namedTotal=None, namedBytes=None, checks=None)
        with self.assertRaises(ValueError):
            check_grid(packet)
        g['named'][0] = None
        check_grid(packet)
        g['named'][1] = 115
        with self.assertRaises(ValueError):
            check_grid(packet)
        g['named'][1] = 113
        g['requests'][1] = 130
        g['requests'][2] = 110
        with self.assertRaises(ValueError):
            check_grid(packet)

    def test_real_zeroes_are_distinct_from_missing_coverage_in_both_exports(self):
        packet = fixture()
        old = dict(day='2026-12-25', sampled=False, partial=True, bots=[])
        clock, daily = exported(packet, old)
        self.assertEqual([d['utc_day'] for d in daily], [old['day'],packet['day']])
        self.assertEqual(len(clock),24)
        self.assertEqual(clock[0]['hour_utc'],'00')
        self.assertEqual(clock[23]['hour_utc'],'23')
        self.assertEqual(clock[0]['requests_excluding_checks'],'100')
        self.assertEqual(clock[0]['named_excluding_checks'],'40')
        self.assertEqual(clock[23]['named_excluding_checks'],'0')
        self.assertEqual(daily[0]['grid_available'],'0')
        for field in ['d1_reads_pct','requests','check_requests','published_external_bytes']:
            self.assertEqual(daily[0][field],'')
        self.assertEqual(daily[1]['grid_available'],'1')
        self.assertEqual(daily[1]['http_sampled'],'1')
        self.assertEqual(daily[1]['d1_reads_pct'],'128.3')
        self.assertEqual(daily[1]['d1_writes_pct'],'')
        self.assertEqual(daily[1]['worker_calls_pct'],'0.0')
        self.assertEqual(daily[1]['response_bytes_excluding_checks'],'3900')
        self.assertEqual(daily[1]['named_bytes_excluding_checks'],'2000')

    def test_subsets_absent_checks_and_unavailable_byte_measurements(self):
        packet = fixture()
        packet['timeGrid'].update(namedTotal=None, namedBytes=None, checks=None)
        packet['timeGrid']['named'][2] = None
        partial = deepcopy(packet)
        del partial['timeGrid']
        del partial['bots'][0]['bytes']
        partial['day'] = '2026-12-26'
        clock, (prior,row) = exported(packet,partial)
        self.assertEqual(clock[0]['hourly_checks_available'],'0')
        self.assertEqual(clock[0]['requests_excluding_checks'],'')
        self.assertEqual(clock[2]['named_requests'],'')
        self.assertEqual(row['named_bytes'],'')
        self.assertEqual(row['named_bytes_excluding_checks'],'')
        self.assertEqual(row['published_family_requests'],'960')
        self.assertEqual(row['published_family_bytes'],'3100')
        self.assertEqual(row['published_external_requests'],'640')
        self.assertEqual(row['published_external_bytes'],'2000')
        self.assertEqual(prior['published_family_bytes'],'')
        self.assertEqual(prior['published_external_bytes'],'')
        self.assertEqual(prior['published_external_requests'],'640')
        packet = fixture()
        packet['bots'] = packet['bots'][:1]
        packet['timeGrid'].update(checkBytes=None,checkTotal=None,checks=None)
        clock, (row,) = exported(packet)
        self.assertEqual(row['requests_excluding_checks'],'')
        self.assertEqual(row['check_bytes'],'')
        self.assertEqual(row['published_external_bytes'],'2000')

"""Publication gates for delayed counter reviews and receiver coverage."""
from datetime import date
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from build import ROOT, block_table, build
import open_reviews
import refresh
import request_history


def packet(*rows):
    return dict(version=1, days=list(rows))


class CounterReviews(unittest.TestCase):
    today = date(2027, 1, 1)
    row = dict(day='2026-12-30', eligible=250, short=20, distributed=190, kept=40)

    def test_minimums_consistency_delay_and_field_allowlist(self):
        row = self.row
        for valid in [row, dict(row, short=None, distributed=None),
                      dict(row, short=0, distributed=250, kept=0),
                      dict(row, short=0, distributed=0, kept=250)]:
            self.assertEqual(open_reviews.check(packet(valid), self.today), packet(valid))
        bad = [dict(row, day='2026-12-31'), dict(row, day='2026-02-30'), dict(row, ip='x'),
               dict(row, kept=41), dict(row, short=9, distributed=201), dict(row, eligible=219, kept=9),
               dict(row, short=None), dict(row, short=None, distributed=None, kept=241),
               dict(row, short=-10, distributed=220), dict(row, short=False, distributed=210),
               dict(row, eligible=2**53), dict(row, eligible=0, short=0, distributed=0, kept=0)]
        for value in [packet(row, row), dict(packet(), version=True), dict(packet(), query=''),
                      *[packet(r) for r in bad]]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                open_reviews.check(value, self.today)

    def test_archive_preserved_and_offline_build_rechecks(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(open_reviews, 'ROOT', Path(tmp)), \
                patch.object(open_reviews, 'read') as read:
            root = Path(tmp)
            shutil.copytree(ROOT/'web', root/'web')
            for name in ('README.md', 'tool.json'):
                shutil.copy(ROOT/name, root/name)
            path = root/'web/data/requests.json'
            original = json.loads(path.read_text())
            first = dict(self.row, day='2026-12-29')
            original['openReviews'] = packet(first)
            path.write_text(json.dumps(original))
            read.return_value = packet(self.row)
            open_reviews.main(True)
            self.assertEqual(json.loads(path.read_text()), original)
            open_reviews.main(False)
            saved = path.read_bytes()
            released = packet(first, self.row)
            self.assertEqual(json.loads(saved), dict(original, openReviews=released))
            read.return_value = packet(dict(first, short=10, distributed=200))
            with self.assertRaises(ValueError):
                open_reviews.main(False)
            self.assertEqual(path.read_bytes(), saved)
            build(root)
            index = (root/'dist/index.html').read_text()
            self.assertRegex(index, r'\./app\.js\?v=[0-9a-f]{16}')
            self.assertRegex(index, r'\./traffic-lens\.js\?v=[0-9a-f]{16}')
            page = (root/'dist/cases/2026-12-24-datadrawer-1/index.html').read_text()
            self.assertIn('predates the five-minute receiver checks', page)
            self.assertNotIn('Unknown<small>Unconfirmed', page)
            self.assertEqual(json.loads((root/'dist/data/open-reviews.json').read_text()), released)
            self.assertNotIn('openReviews', json.loads((root/'dist/data/requests.json').read_text()))
            with patch.object(request_history, 'ROOT', root), patch.object(request_history, 'read', return_value={}), \
                    patch.object(request_history, 'check', return_value=set()), \
                    patch.object(request_history, 'merge', return_value=dict(names={}, days=[], through=self.row['day'])):
                request_history.import_http(False)
            self.assertEqual(json.loads(path.read_text())['openReviews'], released)
            path.write_text(json.dumps(dict(original, openReviews=packet(dict(first, sql='private')))))
            with self.assertRaises(ValueError):
                build(root)

    def test_coverage_labels_are_optional_and_consistent_with_published_bins(self):
        case = json.loads((ROOT/'web/data/archive.json').read_text())['cases'][0]
        case.pop('blockStatus', None)
        case['bins'] = {'0': case['peak']}
        refresh.case(case)
        for status in [{}, {'0': 'count', '-5': 'low', '3': 'zero'}, {'-8':'zero','8':'low'}]:
            refresh.case(dict(case, blockStatus=status))
        for status in [None, [], {'-9': 'zero'}, {'9': 'low'}, {'00': 'count'}, {'1': 'count'},
                       {'0': 'low'}, {'0': 'zero'}, {'1': 3}, {'1': 'unknown'}, {'-1': 'low'}, {'1': 'zero'}]:
            with self.subTest(status=status), self.assertRaises(ValueError):
                refresh.case(dict(case, blockStatus=status))

    def test_extended_checked_context_requires_compatible_case_placement_and_safe_residuals(self):
        archive = json.loads((ROOT/'web/data/archive.json').read_text())
        original = next(c for c in archive['cases'] if c['id']=='2026-12-24-datadrawer-1')
        case = dict(original, bins={'-8':12,'-1':15,'0':301,'8':14},
                    blockStatus={'-8':'count','0':'count','1':'zero','8':'count'})
        refresh.case(case)
        for invalid in [
            dict(case, blockStatus={'1':'zero'}),
            dict(case, blockStatus={'-8':'count','8':'count','-1':'low','1':'zero'},bins={'-8':12,'8':14,'0':301}),
            dict(case, bins={'0':301,'-1':12},blockStatus={'1':'low'}),
            dict(case, bins={'0':310},peak=310,blockStatus={'1':'zero'}),
        ]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                refresh.case(invalid)
        # Even an outer numeric observation requires a sole case that day.
        original['bins']['8'] = 14
        original['blockStatus'] = {'8':'count'}
        refresh.validate(archive)
        archive['cases'].append(dict(original,id='2026-12-24-datadrawer-2'))
        with self.assertRaises(ValueError):
            refresh.validate(archive)

    def test_permanent_chart_labels_and_partial_days(self):
        archive = json.loads((ROOT/'web/data/archive.json').read_text())
        case = next(c for c in archive['cases'] if c['id']=='2026-12-24-datadrawer-1')
        case['blockStatus'] = {}
        self.assertIn('No five-minute block', block_table(case))
        case['blockStatus'] = {'0':'count', '2':'low', '3':'zero'}
        refresh.validate(archive)
        chart = block_table(case)
        self.assertIn('301<small>Checked', chart)
        self.assertIn('15<small>Unconfirmed', chart)
        self.assertIn('Fewer than 10<small>Checked', chart)
        self.assertIn('0<small>Checked', chart)
        self.assertEqual(chart.count('scope="row"'), 4)
        coverage = next(d for d in archive['coverage'] if d['day']==case['day'])
        coverage['minutes'] = 1439
        with self.assertRaises(ValueError):
            refresh.validate(archive)
        case['blockStatus'] = {}
        refresh.validate(archive)


class DailyExport(unittest.TestCase):
    def test_launch_day_is_partial_and_missing_vs_zero_is_preserved(self):
        import csv
        import hashlib
        from build import export_daily
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'archive.json').write_text('{}')
            (root/'open-reviews.json').write_text('{}')
            pair = dict(requests=420, named=320, views=155, opens=40, sampled=True)
            coverage = [dict(day='2026-12-24', minutes=800)] + [
                dict(day=f'2026-12-{i}', minutes=1440, comparison=pair) for i in (25,26,27)]
            reviews = packet(*(dict(day=f'2026-12-{i}', eligible=n, short=0, distributed=0, kept=n)
                              for i,n in [(25,40),(26,40),(27,50)]))
            export_daily(root, dict(coverage=coverage), reviews)
            data=(root/'daily.csv').read_bytes()
            meta=json.loads((root/'daily-release.json').read_text())
            self.assertEqual(meta['sha256']['daily.csv'],hashlib.sha256(data).hexdigest())
            rows=list(csv.DictReader(data.decode().splitlines()))
            self.assertEqual([r['same_eligible_total'] for r in rows],['','','1','0'])
            self.assertEqual(rows[1]['http_start_utc'],'07:09:07')
            self.assertEqual(rows[1]['browser_start_utc'],'07:09:00')
            self.assertEqual(rows[2]['http_sampled'],'1')
            self.assertEqual(rows[2]['browser_flagged'],'')
            self.assertEqual(rows[2]['counter_distributed'],'0')

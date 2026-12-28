"""Artificial rows exercise the UTC gates without copying the private cases."""
import copy
from datetime import date
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
from test_patterns import ROOT, build_fixture, hit, patterns, signature


def examples():
    rows = []
    for stamp, family in [('2026-12-25', 'MirendilBot'), ('2026-12-27', 'SERankingBacklinksBot'),
                          ('2026-12-28', 'SERankingBacklinksBot')]:
        for tool in patterns.DIRECTORIES:
            rows.append(dict(day=stamp, family=family, tool=tool, listed=0,
                             unlisted=121 if tool == 'flightweather' else None))
    airports = dict(day='2026-12-28', id='2026-12-28-airport-gap', until='2026-12-28T03:20:00Z', rows=rows)
    passes = [dict(family=family, day='2026-12-28', start=t, duration=14, seen=39, finish=finish, tied=True)
              for family, finish in [('AhrefsBot', 'openseed'), ('SeltzSitemapFetcher', 'importtrail')]
              for t in [30, 930, 1830]]
    clock = dict(day='2026-12-28', id='2026-12-28-sitemap-clock', until='2026-12-28T02:30:00Z', passes=passes)
    days = ['2026-12-26', '2026-12-27']
    focus = dict(day=days[-1], id='2026-12-27-ix-ledger', family='GPTBot', tool='ix-ledger',
                 days=[dict(day=d, site=50000, toolTotal=2300, familyTotal=2200, paired=1980, opens=22)
                       for d in days])
    jobs = [dict(job=job, requests=13892 if job == 'Browser tasks' else 221, bytes=300000)
            for job in sorted(patterns.JOBS)]
    runs = dict(day=days[-1], id='2026-12-27-browser-tasks',
                days=[dict(day=d, site=50000, jobs=jobs) for d in days],
                windows=[dict(start=11, end=16, requests=540), dict(start=35, end=42, requests=671)])
    return [airports, focus, clock, runs]


class TestWatch(unittest.TestCase):
    def test_archived_signals_and_coverage(self):
        cases = [
            (hit('outside', 'SERankingBacklinksBot', tool='flightweather', volume=360, metric=10),
             [dict(tool='other'), dict(volume=91), dict(metric=20), dict(volume=3900)]),
            (hit('focus', 'GPTBot', tool='fresh-tool', volume=2524, metric=90),
             [dict(volume=999), dict(tool='x' * 81), dict(tool='../not-ok'), dict(metric=86),
              dict(family='SeltzSitemapFetcher')]),
            (hit('clock', 'SeltzSitemapFetcher', volume=3, metric=89),
             [dict(volume=2), dict(metric=721), dict(metric=4), dict(tool='flightweather')]),
            (hit('self', 'CoolCode checks', volume=12000, metric=50),
             [dict(volume=9999), dict(metric=35), dict(tool='other'), dict(family='GPTBot')])]
        latest = date(2026, 12, 28)
        record = dict(day=latest.isoformat(), partial=True, sampled=True, signals=[item for item, _ in cases])
        patterns.check_day(record, latest)
        with self.assertRaises(ValueError):
            patterns.check_day(dict(record, day='2026-12-27'), latest)
        for item, problems in cases:
            for change in problems + [dict(other='Bingbot'), dict(metric=True)]:
                with self.subTest(change=change, kind=item['kind']), self.assertRaises(ValueError):
                    patterns.check_day(dict(record, signals=[dict(item, **change)]), latest)

    def test_invalid_rows_fail_even_when_the_signature_matches(self):
        rows = examples()
        for idx, field, patch_value in [(0, 'rows', dict(listed=2)), (0, 'rows', dict(tool='another')),
                                        (1, 'days', dict(paired=3456)), (1, 'days', dict(opens=5)),
                                        (2, 'passes', dict(start=929)), (2, 'passes', dict(finish='another')),
                                        (3, 'windows', dict(end=34)), (3, 'windows', dict(requests=2)),
                                        (3, 'days', dict(site=100))]:
            row = copy.deepcopy(rows[idx])
            row[field][0].update(patch_value)
            with self.subTest(change=patch_value), patch.dict(patterns.DIGESTS, {row['id']:signature(row)}), \
                    self.assertRaises(ValueError):
                patterns.check_case(row, date(2026, 12, 29))
        with self.assertRaises(ValueError):
            patterns.check_case(rows[0], date(2026, 12, 29))

    def test_pages_casebook_and_sitemap_wait_for_the_last_study_date(self):
        rows = examples()
        with tempfile.TemporaryDirectory() as tmp, patch.dict(patterns.DIGESTS, {c['id']:signature(c) for c in rows}):
            root = Path(tmp)
            shutil.copytree(ROOT / 'web', root / 'web')
            for file in ('README.md', 'tool.json'):
                shutil.copy(ROOT / file, root / file)
            base = dict(start='2026-12-25', through=None, days=[], names={})
            early = dict(base, patterns=dict(patterns.EMPTY, cases=rows[1::2]))
            full = dict(base, patterns=dict(patterns.EMPTY, cases=rows))
            for data, instant in [(early, '2026-12-28T23:59:59+00:00'), (full, '2026-12-29T23:59:59+00:00')]:
                with self.assertRaises(ValueError):
                    build_fixture(root, data, instant)
            for data, stamp, size in [(base, 28, 0), (early, 29, 2), (full, 30, 4)]:
                build_fixture(root, data, f'2026-12-{stamp}T00:00:00+00:00')
                output = root / 'dist'
                home = (output / 'index.html').read_text()
                sitemap = (output / 'sitemap.xml').read_text()
                self.assertEqual('watch-charts.css' in home, bool(size))
                self.assertEqual(len(json.loads((output / 'data/patterns.json').read_text())['cases']), size)
                for row in rows:
                    expected = row in data.get('patterns', patterns.EMPTY)['cases']
                    slug = row['id']
                    article = output / 'cases' / slug / 'index.html'
                    self.assertEqual(slug in sitemap, expected)
                    self.assertEqual(slug in home, expected)
                    self.assertEqual(article.exists(), expected)
                    if expected:
                        self.assertIn('../../watch-charts.css', article.read_text())
                        self.assertIn('data-field-case="' + slug + '"', article.read_text())

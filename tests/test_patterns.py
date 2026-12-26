"""Synthetic examples only. The reviewed case rows come through the dated feed."""
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta, timezone
import hashlib
from io import StringIO
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build import ROOT
import patterns
import request_history
from test_mirendil import build_fixture


def signature(row):
    return hashlib.sha256(json.dumps(row, separators=(',', ':')).encode()).hexdigest()


def hit(kind='rhythm', family='Googlebot', other=None, tool=None, volume=35, metric=33):
    return dict(kind=kind, family=family, other=other, tool=tool, volume=volume, metric=metric)


class TestPatterns(unittest.TestCase):
    def setUp(self):
        self.now = date(2027, 1, 10)
        self.day = dict(day='2027-01-08', sampled=True, partial=False, signals=[
            hit(), hit('boundary', tool='lakeprofiles', volume=505, metric=80),
            hit('sitemap', tool='flightweather', volume=460, metric=90),
            hit('split', tool='planetpapers', other='Bingbot', volume=184, metric=60)])
        self.data = dict(patterns.EMPTY, days=[self.day])
        self.base = dict(start='2026-12-25', through=None, days=[], names={})
        self.shap = dict(id='2026-12-25-shapbot', day='2026-12-25', listedBand=90, outsideBand=0,
                         steps=[[613, 850], [617, 2401]], redirects=414, missing=850)
        self.lake = dict(id='2026-12-26-perplexitybot', day='2026-12-26',
                         first=[[190, n] for n in range(500)] + [[211, n] for n in range(500, 594)],
                         edges=[[(n + 1) % 594, (n - 1) % 594] for n in range(594)], listed=488, unlisted=106)
        self.river = dict(id='2026-12-26-riverbot', day='2026-12-26', checks=25, median=71,
                          low=21, high=119, regular=16, waves=[[44, 57, 600], [88, 117, 270]])
        self.papers = dict(id='2026-12-26-planet-papers', day='2026-12-26', start=100, series=[
            dict(family='GPTBot', minutes=[20]*8, rootBand=90, distinct=None),
            dict(family='OAI-SearchBot', minutes=[30]*8, rootBand=40, distinct=117)])
        self.cases = [self.shap, self.lake, self.river, self.papers]
        self.pins = {c['id']: signature(c) for c in self.cases}

    def test_closed_utc_day_gate_and_immutable_series(self):
        start = datetime(2027, 1, 10, tzinfo=timezone.utc)
        with self.assertRaises(ValueError):
            patterns.merge({}, self.data, start - timedelta(seconds=1))
        saved = patterns.merge({}, self.data, start.astimezone(timezone(-timedelta(hours=4))))
        self.assertEqual(saved, dict(patterns=self.data))
        self.assertEqual(patterns.merge(saved, self.data, start), saved)
        self.assertEqual(patterns.merge(saved, patterns.EMPTY, start + timedelta(days=95)), saved)
        with self.assertRaises(ValueError):
            patterns.merge(saved, dict(self.data, days=[dict(self.day, partial=True)]), self.now)

    def test_unknown_labels_extra_fields_and_impossible_signals_are_rejected(self):
        patterns.check(self.data, self.now)
        invalid = [dict(self.data, version=True), dict(self.data, days=[self.day]*2), dict(self.data, text='x')]
        for change in [dict(day='2026-12-24'), dict(sampled=1), dict(partial=0), dict(url='x'),
                       dict(signals=[hit(), hit()])]:
            invalid.append(dict(self.data, days=[dict(self.day, **change)]))
        for row, changes in zip(self.day['signals'], [
            [dict(kind='unknown'), dict(family='unknown'), dict(other='GPTBot'), dict(tool='site'),
             dict(volume=9), dict(metric=4), dict(metric=True), dict(address='x')],
            [dict(tool='flightweather'), dict(metric=60), dict(volume=475), dict(volume=701)],
            [dict(tool='importtrail'), dict(metric=99), dict(volume=440), dict(volume=634)],
            [dict(other=None),dict(other='Googlebot'),dict(other='unknown'),dict(volume=99),dict(metric=20)]
        ]):
            for change in changes:
                invalid.append(dict(self.data, days=[dict(self.day, signals=[dict(row, **change)])]))
        for item in invalid:
            with self.subTest(item=item), self.assertRaises(ValueError):
                patterns.check(item, self.now)

    def test_case_release_independent_of_daily_signals_and_pinned(self):
        data = dict(patterns.EMPTY, cases=self.cases)
        with self.assertRaises(ValueError):
            patterns.check(data, self.now)
        with patch.dict(patterns.DIGESTS, self.pins):
            saved = patterns.merge({}, data, self.now)
            self.assertEqual(patterns.merge(saved, patterns.EMPTY, self.now), saved)
            for invalid in [self.cases * 2, [dict(self.shap, missing=9)], [dict(self.river, text='x')],
                            [dict(self.lake, day='2026-12-25')], [dict(self.papers, id='unknown')]]:
                with self.assertRaises(ValueError):
                    patterns.check(dict(data, cases=invalid), self.now)
            with self.assertRaises(ValueError):
                patterns.check(data, datetime(2026, 12, 27, 23, 59, 59, tzinfo=timezone.utc))
            patterns.check(data, datetime(2026, 12, 28, 0, 0, tzinfo=timezone.utc))

    def test_build_publishes_only_released_pages_and_separates_burst_counts(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(patterns.DIGESTS, self.pins):
            folder = Path(tmp)
            shutil.copytree(ROOT/'web', folder/'web')
            for name in ('README.md', 'tool.json'):
                shutil.copy(ROOT/name, folder/name)
            public = folder/'dist'
            doc = public/'data/patterns.json'
            # Even a stale bundled copy cannot leak through an offline build.
            (folder/'web/data/patterns.json').write_text('bad')
            (folder/'web/data/manitoba-records.json').write_text('bad')
            build_fixture(folder, self.base)
            self.assertEqual(json.loads(doc.read_text()), patterns.EMPTY)
            self.assertFalse((public/'data/manitoba-records.json').exists())
            self.assertNotIn('data-field-case=', (public/'index.html').read_text())
            saved = dict(self.base, patterns=dict(patterns.EMPTY, cases=self.cases))
            with self.assertRaises(ValueError):
                build_fixture(folder, saved)
            self.assertEqual(json.loads(doc.read_text()), patterns.EMPTY)
            build_fixture(folder, saved, '2026-12-28T00:00:00+00:00')
            self.assertEqual(json.loads(doc.read_text()), saved['patterns'])
            self.assertEqual(json.loads((public/'data/requests.json').read_text()), self.base)
            self.assertEqual((public/'data/archive.json').read_bytes(), (ROOT/'web/data/archive.json').read_bytes())
            self.assertEqual(len(json.loads((public/'data/manitoba-records.json').read_text())), 594)
            home = (public/'index.html').read_text()
            for case in self.cases:
                path = "cases/" + case['id'] + "/"
                self.assertIn(path, (public/'sitemap.xml').read_text())
                page = (public/path/'index.html').read_text()
                self.assertIn('src="../../field-cases.js"', page)
                self.assertIn('/assets/tool-finder.js', page)
                for text in (home, page):
                    self.assertIn('data-field-case="' + case['id'] + '"', text)
                    self.assertIn('/observatory/#patterns', text)
                    self.assertIn(path, text)
            self.assertIn('01:40 through 01:47 UTC', home)

    def test_feed_failure_cannot_replace_good_data_or_block_companion_imports(self):
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2027, 1, 10, tzinfo=tz)

        with tempfile.TemporaryDirectory() as tmp, patch.object(patterns, 'ROOT', Path(tmp)), \
                patch.object(request_history, 'ROOT', Path(tmp)), patch.object(patterns, 'datetime', Clock), \
                patch.object(patterns, 'read', return_value=self.data) as read, patch('studies.main'), \
                patch('behaviour.main'), redirect_stdout(StringIO()):
            file = Path(tmp)/'web/data/requests.json'
            file.parent.mkdir(parents=True)
            file.write_text(json.dumps(self.base))
            patterns.main(True)
            read.assert_called_once_with(patterns.FEED)
            self.assertEqual(json.loads(file.read_text()), self.base)
            with patch.object(request_history, 'read', side_effect=OSError), self.assertRaisesRegex(RuntimeError, 'HTTP history'):
                request_history.main(False)
            self.assertEqual(json.loads(file.read_text())['patterns'], self.data)
            read.return_value = dict(self.data, private=True)
            revised = dict(self.base, through='2026-12-25')
            with patch.object(request_history, 'read', return_value={}), \
                    patch.object(request_history, 'check', return_value=set()), \
                    patch.object(request_history, 'merge', return_value=revised), \
                    self.assertRaisesRegex(RuntimeError, 'crawler patterns'):
                request_history.main(False)
            self.assertEqual(json.loads(file.read_text()), dict(revised, patterns=self.data))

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


def examples():
    window = {'day': '2026-12-26', 'from': '2026-12-25T21:00:00Z', 'until': '2026-12-26T03:00:00Z'}
    ends = list(range(15, 361, 15))

    def activity(family, gaps, rate):
        silent = {minute for i, n in gaps for minute in range(i, i + n)}
        active = [sum(m not in silent for m in range(end - 15, end)) for end in ends]
        return dict(family=family, counts=[n * rate for n in active], active=active, peak=rate, peakAt=0, gaps=gaps)

    meta = activity('meta-webindexer', [[50, 3]], 16)
    return [
        dict(window, id='2026-12-26-meta-webindexer', ends=ends, series=[
            meta, activity('SemrushBot', [[111, 18]], 31)]),
        dict(window, id='2026-12-26-seranking', ends=ends, series=[
            activity('SERankingBacklinksBot', [[45, 50], [150, 53], [257, 8]], 44), meta]),
        dict(window, id='2026-12-26-baiduspider', series=[
            dict(family='Baiduspider', pages=130, json=17, scripts=None, pageBand=80, assetBand=10),
            dict(family='Baiduspider-render', pages=0, json=80, scripts=110, pageBand=0, assetBand=100)])]


def studies():
    window = {'day': '2026-12-26', 'from': '2026-12-26T02:10:00Z', 'until': '2026-12-26T04:10:00Z'}
    return [
        dict(window, id='2026-12-26-seranking-errors', bins=[None, 18] + [0]*13 + [40]*9, gaps=[
            dict(tool='salmonlines', at=10, quiet=65, status=429, adjacent=True, jump=-7),
            dict(tool='telecompulse', at=83, quiet=3, status=200, adjacent=None, jump=None)]),
        dict(window, id='2026-12-26-mj12bot', bursts=[
            dict(at=1, duration=321, count=110, tool='bidwindow', top=40),
            dict(at=39, duration=322, count=115, tool='terminalpulse', top=35),
            dict(at=78, duration=328, count=117, tool='lobbytrail', top=70)]),
        dict(window, id='2026-12-26-ahrefsbot', passes=[
            dict(at=2, duration=100, size=115, seen=43, last=45, missing=[5, 26]),
            dict(at=74, duration=95, size=116, seen=45, last=46, missing=[20])]),
        dict(window, id='2026-12-26-keenable-redirects', groups=[
            dict(at=0, until=60, redirects=108, paired=95),
            dict(at=60, until=120, redirects=157, paired=128)])]


class TestPatterns(unittest.TestCase):
    def setUp(self):
        self.now = date(2027, 1, 10)
        self.day = dict(day='2027-01-08', sampled=True, partial=False, signals=[
            hit(), hit('boundary', tool='lakeprofiles', volume=505, metric=80),
            hit('sitemap', tool='flightweather', volume=460, metric=90),
            hit('split', tool='planetpapers', other='Bingbot', volume=184, metric=60),
            hit('continuous', 'meta-webindexer', volume=990, metric=1000),
            hit('pauses', 'SERankingBacklinksBot', volume=46, metric=51),
            hit('render', 'Baiduspider', 'Baiduspider-render', volume=40, metric=60),
            hit('backoff', 'SERankingBacklinksBot', volume=20, metric=900),
            hit('batches', 'MJ12bot', volume=120, metric=3),
            hit('cutoff', 'AhrefsBot', volume=40, metric=2),
            hit('redirect', 'KeenableBot', volume=50, metric=80)])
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
        self.cases = [self.shap, self.lake, self.river, self.papers] + examples() + studies()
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
             dict(volume=9), dict(metric=4), dict(metric=True), dict(address='x'), dict(family='meta-webindexer')],
            [dict(tool='flightweather'), dict(metric=60), dict(volume=475), dict(volume=701)],
            [dict(tool='importtrail'), dict(metric=99), dict(volume=440), dict(volume=634)],
            [dict(other=None),dict(other='Googlebot'),dict(other='unknown'),dict(volume=99),dict(metric=20)],
            [dict(family='MJ12bot'), dict(metric=989), dict(metric=1441), dict(volume=989), dict(volume=719, metric=720),
             dict(family='unknown'), dict(other='Googlebot')],
            [dict(metric=52), dict(metric=120, volume=121), dict(metric=45, volume=44), dict(tool='flightweather')],
            [dict(metric=61), dict(metric=50), dict(volume=39), dict(other='Baiduspider'), dict(family='Googlebot')],
            [dict(metric=899), dict(metric=21601), dict(volume=19), dict(tool='lakeprofiles')],
            [dict(metric=2), dict(volume=119), dict(other='MJ12bot')],
            [dict(metric=1), dict(volume=39), dict(tool='lakeprofiles')],
            [dict(metric=79), dict(metric=81), dict(volume=49), dict(other='AhrefsBot')],
        ]):
            for change in changes:
                invalid.append(dict(self.data, days=[dict(self.day, signals=[dict(row, **change)])]))
        for item in invalid:
            with self.subTest(item=item), self.assertRaises(ValueError):
                patterns.check(item, self.now)

    def test_reject_malformed_replays_even_with_matching_test_digests(self):
        pauses, batches, cutoff, redirects = studies()
        for case in (
            dict(pauses, bins=[0] * 23), dict(pauses, bins=[1] * 24), dict(pauses, bins=[10] * 24),
            dict(pauses, until='2026-12-27T14:00:00Z'), dict(pauses, raw='secret'),
            dict(pauses, gaps=[dict(pauses['gaps'][0], adjacent=1), pauses['gaps'][1]]),
            dict(batches, bursts=[dict(batches['bursts'][0], top=111), *batches['bursts'][1:]]),
            dict(cutoff, passes=[dict(cutoff['passes'][0], missing=[26, 26]), cutoff['passes'][1]]),
            dict(cutoff, passes=[dict(cutoff['passes'][0], seen=42), cutoff['passes'][1]]),
            dict(redirects, groups=[dict(redirects['groups'][0], until=59), redirects['groups'][1]]),
            dict(redirects, groups=[dict(redirects['groups'][0], paired=130), redirects['groups'][1]]),
        ):
            with patch.dict(patterns.DIGESTS, {case['id']: signature(case)}), self.assertRaises(ValueError):
                patterns.check_case(case, self.now)
        # A reviewed study can predate monitoring. Published daily flags cannot.
        with self.assertRaises(ValueError):
            patterns.check_day(dict(self.day, day='2026-12-26', signals=[self.day['signals'][-1]]), self.now)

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

    def test_comparisons_reject_unreviewed_edits_and_inconsistent_charts(self):
        meta, pauses, files = examples()
        with patch.dict(patterns.DIGESTS, self.pins), self.assertRaises(ValueError):
            patterns.check_case(dict(meta, ends=[360]), self.now)
        for case, changes in [
            (meta, dict(active=[15]*24)), (meta, dict(peakAt=50)), (meta, dict(gaps=[[50, 4]])),
            (pauses, dict(gaps=[[30, 45], [50, 60]])), (pauses, dict(counts=[5]*24)),
            (files, dict(scripts=9)), (files, dict(pageBand=85)), (files, dict(assetBand=30)),
            (files, dict(family='Googlebot')), (files, dict(total=179))
        ]:
            changed = dict(case, series=[dict(case['series'][0], **changes), case['series'][1]])
            with patch.dict(patterns.DIGESTS, {changed['id']: signature(changed)}), self.assertRaises(ValueError):
                patterns.check_case(changed, self.now)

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
            self.assertNotIn('rhythm-charts.css', (public/'index.html').read_text())
            self.assertNotIn('study-charts.css', (public/'index.html').read_text())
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
                if case['id'][11:] in patterns.STUDIES:
                    self.assertIn('href="../../study-charts.css"', page)
                    self.assertIn('2026-12-26 02:10 through 2026-12-26 04:09 UTC', page)
                if case['id'][11:] in patterns.COMPARISONS:
                    self.assertIn('href="../../rhythm-charts.css"', page)
                    self.assertIn('2026-12-25 21:00 through 2026-12-26 02:59 UTC', page)
                for text in (home, page):
                    self.assertIn('data-field-case="' + case['id'] + '"', text)
                    self.assertIn('/observatory/#patterns', text)
                    self.assertIn(path, text)
            self.assertIn('01:40 through 01:47 UTC', home)
            self.assertIn('357 of 360 minutes', home)
            self.assertIn('50 and 53 minutes', home)
            self.assertIn('80% to under 90%', home)
            self.assertIn('href="./rhythm-charts.css"', home)
            self.assertIn('href="./study-charts.css"', home)
            self.assertIn('223 of 265 redirects', home)
            self.assertIn('1 followed a failed request', home)

    def test_feed_failure_cannot_replace_good_data_or_block_companion_imports(self):
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2027, 1, 10, tzinfo=tz)

        with tempfile.TemporaryDirectory() as tmp, patch.object(patterns, 'ROOT', Path(tmp)), \
                patch.object(request_history, 'ROOT', Path(tmp)), patch.object(patterns, 'datetime', Clock), \
                patch.object(patterns, 'read', return_value=self.data) as read, patch('studies.main'), \
                patch('behaviour.main'), patch('http_cases.main'), patch('distributed_cases.main'), \
                patch('open_reviews.main'), patch('bot_claims.main'), patch('certificate_watch.main'), redirect_stdout(StringIO()):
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

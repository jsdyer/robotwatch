from contextlib import redirect_stdout
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from io import StringIO
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import behaviour
import request_history


class BehaviourTests(unittest.TestCase):
    def setUp(self):
        self.now = date(2027, 1, 10)
        self.cell = dict(listed=0, unlisted=150, distinct=150, hits=170,
                         repeats=20, returning=70, gap=True)
        self.feed = dict(checks=50, median=11, bins=[20, None, None, 20] + [0] * 20)
        self.bot = dict(family='KeenableBot', requests=600, bytes=321000, success=500,
                        redirects=90, formats=dict(html=400, csv=60, json=30),
                        directories=dict(flightweather=self.cell), feeds=dict(news=self.feed))
        self.race = dict(tool='another-tool', family='KeenableBot', minutes=90,
                         since='2027-01-07T23:15:00.000Z')
        self.row = dict(day='2027-01-08', sampled=True, partial=False, previous=True,
                        bots=[self.bot], races=[self.race])
        self.archive = dict(version=1, days=[self.row])
        self.incoming = dict(self.archive, comparison=None)

    def test_utc_midnight_after_full_day_hold(self):
        midnight = datetime(2027, 1, 10, tzinfo=timezone.utc)
        self.assertIs(behaviour.check(self.archive, midnight.astimezone(timezone(-timedelta(hours=4)))),
                      self.archive)
        with self.assertRaises(ValueError):
            behaviour.check(self.archive, midnight - timedelta(seconds=1))
        self.assertEqual(behaviour.check(behaviour.EMPTY, date(2026, 12, 24)), behaviour.EMPTY)

    def test_all_directories_feeds_and_missing_fields(self):
        self.bot['directories'].update(gamblingregulatorwatch=dict(self.cell, listed=None, unlisted=None,
                                            hits=None, repeats=None, returning=None, gap=None),
                                       lakeprofiles=dict(self.cell, listed=20, unlisted=130, gap=False))
        self.bot['feeds'].update(latest=dict(checks=10, median=None, bins=[10] + [0] * 23),
                                 notes=dict(checks=17, median=12, bins=[None] * 24))
        self.row['bots'].extend(dict(family=name, requests=18, bytes=0, redirects=None,
                                     success=None, formats={}, feeds={}, directories={})
                                for name in ('GPTBot', 'MirendilBot', 'SemrushBot'))
        self.assertIs(behaviour.check(self.archive, self.now), self.archive)

    def test_no_unapproved_or_inconsistent_data(self):
        for obj, changes in [
            (self.archive, [dict(version=True), dict(comparison={}), dict(days=[self.row] * 2)]),
            (self.row, [dict(day='2026-12-24'), dict(day='20270108'), dict(day=None), dict(url='private'),
                        dict(sampled=1), dict(partial=0), dict(previous=False), dict(bots=[self.bot] * 2),
                        dict(races=[self.race] * 2)]),
            (self.bot, [dict(family='CoolCode checks'), dict(family='Claude-User'), dict(ip='x'),
                        dict(requests=7), dict(bytes=2**53), dict(redirects=7), dict(redirects=91),
                        dict(redirects=110), dict(redirects=599), dict(success=None), dict(success=501),
                        dict(formats={'exe': 50}), dict(formats={'html': 492}), dict(formats={'xml': 2}),
                        dict(formats={'csv': 200, 'json': 297}), dict(feeds={'url': self.feed}),
                        dict(directories={'unapproved': self.cell})]),
            (self.cell, [dict(path='x'), dict(listed=1), dict(listed=10), dict(hits=151, repeats=1),
                         dict(distinct=True), dict(unlisted=149), dict(remaining=0), dict(gap=False),
                         dict(gap=1), dict(returning=7), dict(returning=147), dict(hits=None),
                         dict(listed=None), dict(listed=10, unlisted=144, gap=False)]),
            (self.feed, [dict(checks=1), dict(median=False), dict(median=1440), dict(bins=[0]*23),
                         dict(bins=[None, 9]+[0]*22), dict(bins=[20, 26, None]+[0]*21),
                         dict(bins=[100]+[0]*23), dict(bins=[0]*24), dict(raw='x')]),
            (self.race, [dict(tool='../'), dict(tool='noticeguide'), dict(tool='a'*81), dict(name='x'),
                         dict(family='GPTBot'), dict(minutes=-1), dict(minutes=1), dict(minutes=1500),
                         dict(since='2027-01-08T00:01:30.000Z'), dict(since='2027-01-07')])
        ]:
            for change in changes:
                with self.subTest(change=change):
                    original = obj.copy()
                    obj.update(change)
                    with self.assertRaises(ValueError):
                        behaviour.check(self.archive, self.now)
                    obj.clear()
                    obj.update(original)

    def test_directory_denominators_and_memory(self):
        self.cell.update(listed=0, unlisted=99, distinct=99, hits=99, repeats=0,
                         gap=False, returning=None)
        self.row['previous'] = False
        self.assertIs(behaviour.check(self.archive, self.now), self.archive)
        self.cell.update(listed=490, unlisted=0, distinct=490, hits=490)
        with self.assertRaises(ValueError):
            behaviour.check(self.archive, self.now)

    def test_optional_downloads_and_elapsed_minutes(self):
        self.bot['formats'].update(download=10, xml=0, other=0)
        # Includes time on the current UTC day. Earlier archives can lack the field.
        cap = (date(2027, 1, 8) - date(2026, 12, 25)).days * 1440 + 1439
        for value in (None, 1, 1445, cap):
            self.cell.update(medianReturn=value)
            self.assertIs(behaviour.check(self.archive, self.now), self.archive)
        for value in (0, False, -1, 20.5, cap+1):
            self.cell.update(medianReturn=value)
            with self.subTest(value=value), self.assertRaises(ValueError):
                behaviour.check(self.archive, self.now)
        self.cell.pop('medianReturn')
        for count in (1, 9, 11, None):
            self.bot['formats']['download'] = count
            with self.subTest(count=count), self.assertRaises(ValueError):
                behaviour.check(self.archive, self.now)

    def test_optional_hour_groups_require_an_otherwise_suppressed_chart(self):
        self.feed.update(bins=[None]*12+[0]*12, groups=[20, 20, 10, 0, 0, 0])
        self.assertIs(behaviour.check(self.archive, self.now), self.archive)
        self.feed.update(groups=[20, None, None, 0, 0, 0])
        self.assertIs(behaviour.check(self.archive, self.now), self.archive)
        for groups in ([None]*5, [None]*7, [9, None, 0, 0, 0, 0],
                       [20, 21, None, 0, 0, 0], [30, 10, 0, 0, 0, 0],
                       [20, 20, 0, 10, 0, 0], [20, 20, 0, None, 0, 0],
                       [20, 20, True, 0, 0, 0]):
            self.feed.update(groups=groups)
            with self.subTest(groups=groups), self.assertRaises(ValueError):
                behaviour.check(self.archive, self.now)
        self.feed.update(bins=[10, None, None, None]+[0]*20, groups=[50, 0, 0, 0, 0, 0])
        with self.assertRaises(ValueError):
            behaviour.check(self.archive, self.now)

    def test_optional_redirect_band_must_protect_every_small_residual(self):
        self.bot.update(requests=1000, redirects=None, redirectBand=4)
        self.assertIs(behaviour.check(self.archive, self.now), self.archive)
        for changes in [dict(requests=999), dict(redirects=410), dict(redirectBand=5),
                        dict(redirectBand=None), dict(redirectBand=4.0),
                        dict(success=None, formats={}), dict(success=982, redirectBand=0),
                        dict(success=499, formats={}, redirectBand=4)]:
            original = self.bot.copy()
            self.bot.update(changes)
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                behaviour.check(self.archive, self.now)
            self.bot.clear()
            self.bot.update(original)
        self.bot.update(success=981, redirectBand=0)
        self.assertIs(behaviour.check(self.archive, self.now), self.archive)

    def test_retain_older_observations_on_repeat_and_rolloff(self):
        initial = dict(other='unchanged')
        saved = behaviour.merge(initial, self.incoming, self.now)
        self.assertEqual(saved, dict(initial, behaviour=self.archive))
        self.assertEqual(behaviour.merge(saved, self.incoming, self.now), saved)
        latest = dict(self.row, day='2027-04-12', bots=[], races=[])
        revised = behaviour.merge(saved, dict(self.incoming, days=[latest]), date(2027, 4, 20))
        self.assertEqual(revised['behaviour']['days'], [self.row, latest])
        changed = deepcopy(self.incoming)
        changed['days'][0]['bots'][0]['requests'] = 610
        with self.assertRaises(ValueError):
            behaviour.merge(saved, changed, self.now)
        with self.assertRaises(ValueError):
            behaviour.merge(saved, dict(self.incoming, private='secret'), self.now)

    def test_independent_case_gate_and_retention(self):
        stub = dict(day=behaviour.START, tools=[])
        with self.assertRaises(ValueError):
            behaviour.merge({}, dict(self.incoming, comparison=stub), self.now)
        with patch('comparison.check', return_value=stub) as check:
            initial = behaviour.merge({}, dict(self.incoming, comparison=stub), self.now)
            check.assert_called_once_with(stub, self.now)
            self.assertEqual(initial['comparison'], stub)
            rolled = behaviour.merge(initial, dict(behaviour.EMPTY, comparison=None), self.now)
            self.assertEqual(rolled, initial)
            check.assert_called_with(stub, self.now)

    def test_check_only_atomic_updates_and_feed_isolation(self):
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2027, 1, 10, tzinfo=tz)
        with tempfile.TemporaryDirectory() as tmp, patch.object(behaviour, 'ROOT', Path(tmp)), \
                patch.object(request_history, 'ROOT', Path(tmp)), patch.object(behaviour, 'datetime', Clock), \
                patch.object(behaviour, 'read', return_value=self.incoming) as read, \
                patch('studies.main'), patch('patterns.main'), patch('http_cases.main'), patch('distributed_cases.main'), \
                patch('open_reviews.main'), patch('bot_claims.main'), patch('certificate_watch.main'), redirect_stdout(StringIO()):
            path = Path(tmp) / 'web/data/requests.json'
            path.parent.mkdir(parents=True)
            initial = dict(start=behaviour.START, through=None, days=[], names={})
            path.write_text(json.dumps(initial))
            behaviour.main(True)
            read.assert_called_once_with(behaviour.FEED)
            self.assertEqual(json.loads(path.read_text()), initial)
            with patch.object(request_history, 'read', side_effect=OSError), \
                    self.assertRaisesRegex(RuntimeError, 'HTTP history'):
                request_history.main(False)
            self.assertEqual(json.loads(path.read_text()), dict(initial, behaviour=self.archive))
            before = path.read_bytes()
            read.return_value = dict(self.incoming, comparison={'private': 'never save'})
            with self.assertRaises(ValueError):
                behaviour.main(False)
            self.assertEqual(path.read_bytes(), before)
            revised = dict(initial, through=behaviour.START)
            with patch.object(request_history, 'read', return_value={}), \
                    patch.object(request_history, 'check', return_value=set()), \
                    patch.object(request_history, 'merge', return_value=revised), \
                    self.assertRaisesRegex(RuntimeError, 'crawler behaviour'):
                request_history.main(False)
            self.assertEqual(json.loads(path.read_text()), dict(revised, behaviour=self.archive))

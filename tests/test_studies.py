from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import studies


class StudyTests(unittest.TestCase):
    def setUp(self):
        self.now = date(2027, 1, 12)
        self.empty = dict(version=1, cards=24, airport=dict(date=studies.START, listed=489, unlisted=2880), days=[])
        self.groups = dict(listed=dict(requests=14, distinct=10), unlisted=dict(requests=0, distinct=0))
        self.bot = dict(family='GPTBot', groups=self.groups)
        self.row = dict(day='2027-01-10', sampled=True, partial=False, edition='2027-01-04', bots=[self.bot])
        self.feed = dict(self.empty, days=[self.row])

    def test_release_boundary_uses_utc_including_the_first_eligible_day(self):
        self.assertIs(studies.check(self.empty, date(2026, 12, 25)), self.empty)
        self.row.update(day=studies.START, edition=None, bots=[])
        utc = datetime(2026, 12, 27, tzinfo=timezone.utc)
        with self.assertRaises(ValueError):
            studies.check(self.feed, utc - timedelta(seconds=1))
        local = utc.astimezone(timezone(timedelta(hours=-4)))
        self.assertIs(studies.check(self.feed, local), self.feed)
        self.row.update(day='2026-12-24')
        with self.assertRaises(ValueError):
            studies.check(self.feed, self.now)

    def test_all_six_studies_and_suppressed_groups(self):
        for key in 'links map both changing stable html json allowed excluded'.split():
            self.groups[key] = dict(requests=25, distinct=24)
        self.groups.update(forward=dict(requests=18, distinct=10, order=0),
                           reverse=dict(requests=20, distinct=20, order=None))
        self.row['bots'] += [dict(family=name, groups=dict(forward=dict(requests=10, distinct=10, order=100)))
                             for name in ('KeenableBot', 'SemrushBot', 'MirendilBot')]
        self.assertEqual(studies.merge(self.empty, self.feed, self.now), self.feed)
        self.row['edition'] = None
        with self.assertRaises(ValueError):
            studies.check(self.feed, self.now)

    def test_reject_unknown_fields_bad_dates_duplicates_and_non_public_labels(self):
        for obj, changes in [
                (self.feed, [dict(cards=25), dict(version=True), dict(days=None), dict(url='x'),
                             dict(days=[self.row, self.row])]),
                (self.feed['airport'], [dict(listed=488), dict(unlisted=2880.0), dict(date='2026-12-20')]),
                (self.row, [dict(day='2027-01-11'), dict(day='20270110'), dict(day=None), dict(ip='x'),
                            dict(partial=0), dict(sampled=1), dict(bots=[self.bot, self.bot]),
                            dict(edition='2027-01-11'), dict(edition='2027-01-00')]),
                (self.bot, [dict(family='CoolCode checks'), dict(family='ChatGPT-User'), dict(family='Other'),
                            dict(groups={}), dict(path='x'), dict(groups=dict(links=dict(requests=0, distinct=0)))])]:
            for patch_data in changes:
                with self.subTest(change=patch_data):
                    original = obj.copy()
                    obj.update(patch_data)
                    with self.assertRaises(ValueError):
                        studies.check(self.feed, self.now)
                    obj.clear()
                    obj.update(original)

    def test_reject_tiny_malformed_and_overfull_cells(self):
        for key, changes in [
                ('listed', [dict(requests=10, distinct=9), dict(requests=9, distinct=10),
                            dict(requests=1, distinct=0), dict(requests=True, distinct=0),
                            dict(requests=10, distinct=10, order=None), dict(requests=490, distinct=490)]),
                ('unlisted', [dict(requests=2881, distinct=2881)]),
                ('changing', [dict(requests=25, distinct=25), dict(requests=10, distinct=10, id='x')]),
                ('unknown', [dict(requests=10, distinct=10)]),
                ('reverse', [dict(requests=10, distinct=10), dict(requests=0, distinct=0, order=0)] +
                 [dict(requests=10, distinct=10, order=x) for x in (-1, 101, 1.5, True)])]:
            for cell in changes:
                with self.subTest(key=key, cell=cell):
                    copy = deepcopy(self.feed)
                    copy['days'][0]['bots'][0]['groups'][key] = cell
                    with self.assertRaises(ValueError):
                        studies.check(copy, self.now)

    def test_zero_needs_positive_evidence_in_the_same_domain(self):
        positive = dict(requests=15, distinct=13)
        zero = dict(requests=0, distinct=0)
        for group in [dict(listed=zero, links=positive), dict(listed=positive, allowed=zero)]:
            self.bot['groups'] = group
            with self.assertRaises(ValueError):
                studies.check(self.feed, self.now)
        self.bot['groups'] = dict(links=positive, map=zero, unlisted=positive, listed=zero)
        self.assertIs(self.feed, studies.check(self.feed, self.now))

    def test_rolling_feed_keeps_older_days_and_rejects_changes(self):
        now = date(2027, 4, 1)
        self.row['edition'] = None
        later = dict(self.row, day='2027-03-27', bots=[])
        latest = dict(self.row, day='2027-03-28', bots=[])
        new = dict(self.empty, days=[latest, later])
        saved = studies.merge(self.feed, new, now)
        self.assertEqual(saved['days'], [self.row, later, latest])
        self.assertEqual(studies.merge(saved, new, now), saved)
        self.assertEqual(studies.merge(saved, self.empty, now), saved)
        changed = dict(self.empty, days=[dict(later, partial=True)])
        with self.assertRaises(ValueError):
            studies.merge(saved, changed, now)

    def test_check_only_and_failed_import_both_preserve_disk_copy(self):
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2027, 1, 12, tzinfo=tz)

        with tempfile.TemporaryDirectory() as tmp, patch.object(studies, 'ROOT', Path(tmp)), \
                patch.object(studies, 'datetime', Clock), \
                patch.object(studies, 'read', return_value=self.feed) as read:
            path = Path(tmp) / 'web/data/requests.json'
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps(dict(names={}, days=[])))
            studies.main(check_only=True)
            read.assert_called_once_with(studies.FEED)
            self.assertEqual(json.loads(path.read_text()), dict(names={}, days=[]))
            studies.main(check_only=False)
            before = path.read_bytes()
            self.assertEqual(json.loads(before), dict(names={}, days=[], studies=self.feed))
            self.groups['listed']['requests'] += 1
            with self.assertRaises(ValueError):
                studies.main(check_only=False)
            self.assertEqual(path.read_bytes(), before)


    def test_study_feed_failure_still_saves_the_http_update_and_vice_versa(self):
        import request_history
        with tempfile.TemporaryDirectory() as tmp, patch.object(request_history, 'ROOT', Path(tmp)), \
                patch.object(studies, 'ROOT', Path(tmp)), patch('behaviour.main'), patch('patterns.main'), patch('http_cases.main'), patch('distributed_cases.main'), \
                patch('open_reviews.main'), patch('bot_claims.main'), patch('certificate_watch.main'):
            path = Path(tmp)/'web/data/requests.json'
            path.parent.mkdir(parents=True)
            http = dict(start=studies.START, through=None, days=[], names={})
            path.write_text(json.dumps(http))
            with patch.object(request_history, 'read', side_effect=OSError), \
                    patch.object(studies, 'read', return_value=self.feed), \
                    patch.object(studies, 'merge', return_value=self.feed):
                with redirect_stdout(StringIO()) as log, self.assertRaisesRegex(RuntimeError, 'HTTP history'):
                    request_history.main(False)
            self.assertIn('::warning::HTTP history unavailable', log.getvalue())
            self.assertEqual(json.loads(path.read_text()), dict(http, studies=self.feed))
            revised = dict(http, names={'x': 'Example'})
            with patch.object(request_history, 'read', return_value={}), \
                    patch.object(request_history, 'check', return_value=set()), \
                    patch.object(request_history, 'merge', return_value=revised), \
                    patch.object(studies, 'read', side_effect=OSError):
                with redirect_stdout(StringIO()) as log, self.assertRaisesRegex(RuntimeError, 'crawler experiments'):
                    request_history.main(False)
            self.assertIn('::warning::crawler experiments unavailable', log.getvalue())
            self.assertEqual(json.loads(path.read_text()), dict(http, names={'x':'Example'}, studies=self.feed))

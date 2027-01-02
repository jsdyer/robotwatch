"""Validate the public API and exercise the independent evidence sources."""
from datetime import date
from pathlib import Path
from unittest.mock import patch
import json
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import bot_claims as bc

TODAY = date(2027, 1, 4)
CASE = dict(bot='Bingbot', outside=27, settings=10, source='worker')


def packet(case=CASE, stamp='2027-01-02'):
    return dict(version=1, days=[dict(day=stamp, cases=[case])])


class ClaimTests(unittest.TestCase):
    def test_immutable_release_and_product_gate(self):
        self.assertEqual(len(bc.PRODUCTS), 30)
        for bot in bc.PRODUCTS:
            data = packet(dict(CASE, bot=bot))
            self.assertEqual(bc.merge(data, data, TODAY), data)
            self.assertEqual(bc.merge(data, bc.EMPTY, TODAY), data)
        for stamp in ('2027-01-01', '2027-01-03', '2027-01-04'):
            with self.assertRaises(ValueError):
                bc.check(packet(stamp=stamp), TODAY)
        with self.assertRaises(ValueError):
            bc.merge(packet(), packet(dict(CASE, outside=30)), TODAY)
        repeat = packet()
        repeat['days'][0]['cases'].append(CASE)
        with self.assertRaises(ValueError):
            bc.check(repeat, TODAY)

    def test_private_or_unreviewed_data_cannot_ship(self):
        for edit in (dict(outside=9, settings=None), dict(outside=True), dict(settings=8),
                     dict(settings=20), dict(settings=28), dict(settings=False),
                     dict(host='original'), dict(source='browser'), dict(peer='private'), dict(bot='unlisted')):
            with self.subTest(edit=edit), self.assertRaises(ValueError):
                bc.check(packet(dict(CASE, **edit)), TODAY)
        for settings in (None, 0, 10, 27):
            bc.check(packet(dict(CASE, settings=settings)), TODAY)

    def test_pageviews_and_calls_are_never_combined(self):
        rows = [dict(day='2027-01-02', family='Bingbot', network=dict(match=0, outside=61)),
                dict(day='2027-01-02', family='GPTBot', network=dict(match=50, outside=0)),
                dict(day='2027-01-02', family='OAI-SearchBot'),
                dict(day='2027-01-03', family='Googlebot', network=dict(match=0, outside=99))]
        before = packet()
        self.assertEqual(bc.publication(before, rows, TODAY)['days'][0]['cases'],
                         [CASE, dict(source='browser', bot='Bingbot', outside=61, settings=None)])
        self.assertEqual(before, packet())

    def test_failed_refresh_keeps_other_sections_and_previous_cases(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(bc, 'ROOT', Path(tmp)):
            path = Path(tmp) / 'web/data/requests.json'
            path.parent.mkdir(parents=True)
            path.write_text('{"other":123}')
            with patch.object(bc, 'datetime') as clock, patch.object(bc, 'read', return_value=packet()):
                clock.now.return_value.date.return_value = TODAY
                bc.main(True)
                self.assertEqual(json.loads(path.read_text()), dict(other=123))
                bc.main(False)
                with patch.object(bc, 'read', return_value=packet(dict(CASE, settings=2))), self.assertRaises(ValueError):
                    bc.main(False)
            self.assertEqual(json.loads(path.read_text()), dict(other=123, botClaims=packet()))

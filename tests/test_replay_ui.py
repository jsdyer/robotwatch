"""Exercise both static readers with a wholly synthetic airport trail."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from mirendil import DAY, FAMILY, render


class AirportReader(unittest.TestCase):
    def setUp(self):
        self.packet = dict(day=DAY, partial=True, sampled=True)
        self.bot = dict(family=FAMILY, requests=500, missing=None, large=0,
                        tools=[dict(tool='flightweather', requests=460)])
        self.data = dict(size=1000, sitemap=55, closed=25, regions=3, listed=10,
                         bins=[[minute, 22, list(range(i*20+1, i*20+21))]
                               for i, minute in enumerate([60, *range(62, 76)])])

    def reader(self, replay):
        return render((self.packet, self.bot), {'flightweather': 'Flight Weather'},
                      'https://example.org/', replay)

    def test_interval_table_and_six_minute_subset_are_available_without_js(self):
        study, article = self.reader(self.data)
        for page in (study, article):
            self.assertIn('data-airport-replay', page)
            self.assertIn('300 different airport pages', page)
            self.assertIn('01:00–01:01', page)
            self.assertEqual(page.count('<th scope="row">'), 15)
            self.assertIn('six minutes starting at 01:04', page)
            self.assertIn('132 requests', page)
            self.assertIn('120 different airports', page)
            self.assertIn('10 appeared in the', page)
        self.assertIn('../../replay.js', article)
        self.assertIn('../../replay.css', article)

    def test_reader_requires_both_replay_and_approved_destination(self):
        for page in self.reader(None):
            self.assertNotIn('data-airport-replay', page)
            self.assertNotIn('replay.js', page)
        self.bot['tools'] = []
        for page in self.reader(self.data):
            self.assertNotIn('data-airport-replay', page)
            self.assertNotIn('flightweather', page)
            self.assertNotIn('replay.js', page)

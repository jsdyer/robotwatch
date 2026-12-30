"""A simulated clock and a temporary project keep test counts out of the archive."""
from datetime import datetime, timezone
from pathlib import Path
import json
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build import build, ROOT
from mirendil import DAY, SLUG


def sample():
    tools = [{'tool': 'small', 'requests': 18}, {'tool': 'big', 'requests': 130}]
    bot = dict(family='MirendilBot', requests=170, tools=tools, missing=None, large=0, bytes=15000)
    packet = dict(day=DAY, partial=True, sampled=True, bots=[bot])
    return dict(start=DAY, through=DAY, days=[packet], names={'small': 'A <script> & B', 'big': 'Big example'})


def build_fixture(root, data, instant='2026-12-27T00:00:00+00:00'):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=timezone.utc):
            return datetime.fromisoformat(instant).astimezone(tz)
    destination = root / 'web/data/requests.json'
    destination.write_text(json.dumps(data))
    # These fixtures rewind the clock to a reviewed study's original release.
    # Keep newer automatic observations out of that simulated snapshot.
    destination.with_name('http-cases.json').write_text(json.dumps(dict(version=1, cases=[])))
    with patch('datetime.datetime', Clock):
        build(root)


class MirendilStudy(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        shutil.copytree(ROOT / 'web', self.root / 'web')
        for file in ('README.md', 'tool.json'):
            shutil.copy(ROOT / file, self.root / file)
        self.out = self.root / 'dist'
        self.permanent = self.out / 'cases' / SLUG / 'index.html'

    def test_eligible_day_generates_both_pages_without_creating_a_burst(self):
        build_fixture(self.root, sample())
        self.assertIn(f'cases/{SLUG}/', (self.out / 'sitemap.xml').read_text())
        self.assertIn(f'./cases/{SLUG}/', (self.out / 'index.html').read_text())
        for path in (self.permanent, self.out / 'index.html'):
            page = path.read_text()
            self.assertIn('170 HTTP requests', page)
            self.assertIn('15,000', page)
            self.assertIn('Partial day · Sampled estimates', page)
            self.assertIn('404 responses</dt><dd>Unavailable', page)
            self.assertIn('Watched file requests</dt><dd>0', page)
            self.assertNotIn('A <script> & B', page)
            self.assertLess(page.index('Big example'), page.index('A &lt;script&gt; &amp; B'))
            self.assertIn('https://crawler.mirendil.dev/ips.json', page)
            self.assertIn('https://crawler.mirendil.dev/bot', page)
            self.assertIn('user agent', page)
            self.assertIn('76.5%', page)
            self.assertNotIn('/flightweather/airports/', page)
        self.assertIn('../../data/requests.json', self.permanent.read_text())
        for name in ('archive.json', 'status.json'):
            self.assertEqual((self.out / 'data' / name).read_bytes(), (ROOT / 'web/data' / name).read_bytes())

    def test_airport_example_requires_a_released_flightweather_row(self):
        data = sample()
        data['names']['flightweather'] = data['names'].pop('small')
        data['days'][0]['bots'][0]['tools'][0]['tool'] = 'flightweather'
        build_fixture(self.root, data)
        self.assertIn('/flightweather/airports/', self.permanent.read_text())

    def test_unreleased_wrong_name_and_wrong_day_are_absent(self):
        other = sample()
        other['days'][0]['bots'][0]['family'] = 'ShapBot'
        later = sample()
        later['through'] = later['days'][0]['day'] = '2026-12-26'
        for data in (dict(start=DAY, through=None, days=[], names={}), other, later):
            build_fixture(self.root, data, '2026-12-28T00:00:00+00:00')
            self.assertFalse(self.permanent.exists())
            self.assertNotIn(SLUG, (self.out / 'sitemap.xml').read_text())
            self.assertNotIn('id="mirendilbot"', (self.out / 'index.html').read_text())

    def test_delayed_and_privacy_validation_run_before_rendering(self):
        with self.assertRaises(ValueError):
            build_fixture(self.root, sample(), '2026-12-26T23:59:59+00:00')
        for invalid in ({'missing': 2}, {'large': 167}, {'referrer': 'private'}):
            data = sample()
            data['days'][0]['bots'][0].update(invalid)
            with self.assertRaises(ValueError):
                build_fixture(self.root, data)
        self.assertFalse(self.permanent.exists())

    def test_no_tools_or_bytes_and_a_later_date_do_not_invent_data(self):
        data = sample()
        data['names'] = {}
        bot = data['days'][0]['bots'][0]
        del bot['bytes']
        bot['tools'] = []
        data['through'] = '2026-12-26'
        data['days'].append(dict(day=data['through'], sampled=False, partial=False, bots=[dict(bot, requests=999)]))
        build_fixture(self.root, data, '2026-12-28T00:00:00+00:00')
        page = self.permanent.read_text()
        self.assertIn('No tool counts were released', page)
        self.assertIn('Response bytes</dt><dd>Unavailable', page)
        self.assertNotIn('999 HTTP requests', page)


    # Use a temporary case with synthetic observations only.
    def test_holds_and_publishes_the_same_reviewed_chart_in_both_readers(self):
        import hashlib
        data = sample()
        data['names'] = {'flightweather': 'Flight Weather'}
        bot = data['days'][0]['bots'][0]
        bot.update(requests=750, tools=[dict(tool='flightweather', requests=690)])
        replay = dict(day=DAY, family='MirendilBot', tool='flightweather', size=800, sitemap=70,
                      closed=21, listed=0, regions=2,
                      bins=[[minute, 25, list(range(i*20+1,i*20+21))]
                            for i,minute in enumerate([60,*range(62,76)])])
        data['days'][0]['trails'] = dict(partial=True, sampled=True, runs=[], replay=replay)
        from studies import EMPTY
        control = dict(listed=dict(requests=12, distinct=12), unlisted=dict(requests=42, distinct=36))
        focus = dict(control, listed=dict(requests=0, distinct=0))
        data['studies'] = dict(EMPTY, days=[dict(day=DAY, sampled=True, partial=True, edition=None, bots=[
            dict(family='MirendilBot', groups=focus),
            dict(family='SemrushBot', groups=control),
            dict(family='KeenableBot', groups=dict(unlisted=control['unlisted']))])])
        digest = hashlib.sha256(json.dumps(replay, separators=(',', ':')).encode()).hexdigest()
        with self.assertRaises(ValueError):
            build_fixture(self.root, data)
        with patch('request_history.AIRPORT_DIGEST', digest):
            with self.assertRaises(ValueError):
                build_fixture(self.root, data, '2026-12-26T23:59:59+00:00')
            build_fixture(self.root, data)
            for path in (self.permanent, self.out / 'index.html'):
                page = path.read_text()
                self.assertIn('replay.js', page)
                self.assertIn('replay.css', page)
                self.assertIn('300 different airport pages', page)
                self.assertIn('0 of 36 · 0.0%', page)
                self.assertIn('12 of 48 · 25.0%', page)
                self.assertNotIn('KeenableBot', page)
                self.assertIn('?study-day=2026-12-25#experiments', page)
            self.assertNotIn('studies', json.loads((self.out/'data/requests.json').read_text()))
            self.assertEqual(data['studies'], json.loads((self.out/'data/studies.json').read_text()))
            bot['tools'][0]['requests'] = 380
            with self.assertRaises(ValueError):
                build_fixture(self.root, data)
            bot['tools'] = []
            with self.assertRaises(ValueError):
                build_fixture(self.root, data)

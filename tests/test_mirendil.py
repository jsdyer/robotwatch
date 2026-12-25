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

"""Offline rendering fixtures. Each source keeps its own delayed network counts."""
from datetime import date
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from identity_pages import render

PAGE = (ROOT / 'web' / 'index.html').read_text(encoding='utf-8')
ORIGIN = 'https://coolcode.ca/robotwatch/'


class IdentityTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.stage = Path(temp.name)
        self.links, self.slugs = [], []

    def page(self, today, days=(), bots=(), certificates=None):
        return render(self.stage, PAGE, ORIGIN, self.links, self.slugs, date.fromisoformat(today),
                      dict(version=1, days=list(days)), bots, certificates)

    def test_no_release_keeps_context_without_inferring_missing_results(self):
        page = self.page('2027-01-03', bots=[
            dict(family='Googlebot', day='2026-12-28', views=20, network=dict(match=20, outside=0)),
            dict(family='Googlebot', day='2026-12-29', views=99),
            dict(family='Googlebot', day='2026-12-30', views=25, network=dict(match=10, outside=15)),
            dict(family='OAI-SearchBot', day='2026-12-27', views=30, network=dict(match=30, outside=0)),
            dict(family='OAI-SearchBot', day='2027-01-02', views=50, network=dict(match=50, outside=0)),
        ])
        self.assertEqual(page.count('No public case yet'), 2)
        self.assertIn('2 days checked · 2026-12-28 to 2026-12-30 UTC', page)
        self.assertIn('<b>30</b> on the list · <b>15</b> outside', page)
        self.assertIn('1 day checked · 2026-12-27 UTC', page)
        self.assertIn('<b>30</b> on the list · <b>0</b> outside', page)
        self.assertIn('https://github.com/jsdyer/robotwatch#experiment-calendar', page)
        self.assertIn('3 January to 1 February 2027', page)
        self.assertNotIn('href="#api-launch"', page)
        self.assertNotIn('api-launch/#al-label', page)
        self.assertFalse(self.links or self.slugs)
        self.assertFalse((self.stage / 'cases').exists())

    def test_historical_browser_and_delayed_api_studies_stay_separate(self):
        old = dict(day='2026-12-26', cases=[dict(source='browser', bot='Other Google', outside=10, settings=None)])
        newer = dict(day='2027-01-02', cases=[
            dict(source='worker', bot='Googlebot', outside=31, settings=12),
            dict(source='browser', bot='Googlebot', outside=19, settings=None),
            dict(source='worker', bot='Claude-User', outside=11, settings=None)])
        page = self.page('2027-01-04', [old, newer])
        self.assertIn('href="#api-launch"', page)
        self.assertIn('href="./cases/2027-01-02-api-launch/#al-label"', page)
        self.assertEqual(len(self.links), 4)
        self.assertEqual(len(set(self.slugs)), 4)
        css, = self.stage.glob('identity-*.css')
        self.assertIn(f'href="./{css.name}"', page)
        for slug in self.slugs:
            self.assertIn(f'class="box paper study" id="{slug}"', page)
            self.assertIn(f'href="#{slug}"', page)
            self.assertIn(f'href="./cases/{slug}/"', ''.join(self.links))
            article = (self.stage / 'cases' / slug / 'index.html').read_text(encoding='utf-8')
            self.assertIn(f'href="{ORIGIN}cases/{slug}/"', article)
            self.assertIn(f'href="../../#{slug}"', article)
            self.assertIn(f'href="../../{css.name}"', article)
            self.assertIn('href="../../data/bot-claims.json"', article)
            self.assertNotIn('<script', article)
            if slug.endswith('worker-googlebot'):
                self.assertIn('31 API requests', article)
                self.assertIn('<b>12</b>', article)
                self.assertIn('partial', article)
            elif slug.endswith('worker-claude-user'):
                self.assertIn('withheld', article)
                self.assertNotIn('<b>0</b>', article)
            else:
                self.assertIn('pageviews', article)
                self.assertNotIn('settings', article)
        self.assertEqual(page.count('data-keywords="bot impersonation network mismatch'), 4)

    def test_reject_unreleased_records_before_generating_files(self):
        record = dict(source='worker', bot='Googlebot', outside=10, settings=None)
        for day, item in [('2027-01-02', record), ('2027-01-01', record),
                          ('2027-01-01', dict(record, source='browser', outside=9))]:
            with self.assertRaises(ValueError):
                self.page('2027-01-03', [dict(day=day, cases=[item])])
        self.assertFalse(self.links or self.slugs)
        self.assertFalse((self.stage / 'cases').exists())

    def test_certificate_snapshots_respect_delay_and_separate_misses_from_gaps(self):
        first = dict(day='2027-01-02', www='wildcard', api='exact')
        packet = dict(version=1, days=[first])
        before = self.page('2027-01-03')
        self.assertIn('First results can appear on 4 January 2027', before)
        self.assertNotIn('iw-cert-counts', before)
        with self.assertRaises(ValueError):
            self.page('2027-01-03', certificates=packet)
        empty = self.page('2027-01-04', certificates=dict(version=1, days=[]))
        self.assertIn('No daily records published yet', empty)
        self.assertNotIn('iw-cert-counts', empty)
        released = self.page('2027-01-04', certificates=packet)
        self.assertIn('1 of 1 eligible date published', released)
        self.assertLess(released.index('href="./data/certificate-watch.json"'), released.index('href="#api-launch"'))
        packet['days'].append(dict(day='2027-01-04', www=None, api='both'))
        page = self.page('2027-01-06', certificates=packet)
        self.assertIn('2 of 3 eligible dates published · 1 without a record', page)
        www, api = page.split('iw-cert-counts">', 1)[1].split('</dl></div>', 2)[:2]
        self.assertIn('1 day observed', www)
        self.assertIn('Wildcard only</dt><dd>1', www)
        self.assertIn('Unknown</dt><dd>1', www)
        self.assertIn('2 days observed', api)
        self.assertIn('Exact only</dt><dd>1', api)
        self.assertIn('Both</dt><dd>1', api)
        self.assertIn('Wildcard only</dt><dd>0', api)

    def test_certificate_survey_is_bounded_and_handles_unavailable_checks(self):
        last = dict(day='2027-04-01', www=None, api='exact')
        page = self.page('2027-04-06', certificates=dict(version=1, days=[last]))
        self.assertIn('Through 2027-04-01 UTC · 1 of 90 eligible dates', page)
        self.assertIn('No usable checks', page)
        self.assertIn('Exact only</dt><dd>—', page)
        self.assertIn('Unknown</dt><dd>1', page)
        for rows in ([last, last], [dict(last, api='invalid')], [dict(last, day='2027-01-01')],
                     [dict(last, day='2027-04-02')]):
            with self.assertRaises(ValueError):
                self.page('2027-04-06', certificates=dict(version=1, days=rows))

    def test_wildcard_illustration_uses_local_controls_and_example_names(self):
        page = self.page('2027-01-02')
        section = page.split('id="wildcards"', 1)[1].split('</section>', 1)[0]
        self.assertNotIn('src=', section)
        self.assertNotIn('<form', section)
        self.assertEqual(section.count('aria-controls="iw-result"'), 2)
        self.assertIn('aria-live="polite"', section)
        self.assertIn('maps.example.org', section)
        self.assertIn('v2.api.example.org', section)
        self.assertNotIn('href="https://api.', section)
        self.assertNotIn('iw-track', page)

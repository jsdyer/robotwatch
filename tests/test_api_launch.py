"""Publication and disclosure rules for the independently reviewed API study."""
from copy import deepcopy
from datetime import date
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from api_launch import SLUG, load, render, validate


ORIGIN = 'https://coolcode.ca/robotwatch/'
PAGE = '<head></head><!-- API launch preview --><!-- API launch study -->'
FILE = 'api-launch-2027-01-02.json'


class ApiLaunchTests(unittest.TestCase):
    def setUp(self):
        self.data = load()

    def test_reviewed_source_has_only_approved_aggregates(self):
        self.assertEqual(self.data, {
            'day': '2027-01-02', 'host': 'api.coolcode.ca',
            'requests': 658, 'notFound': 599, 'paths': 224,
            'blocks': [282, 51, 11, 11, 18, 226],
            'labels': {
                'WhiteWebSecurity': [223, 184], 'LeakIX': [126, 28],
                'Claude-User': [122, None], 'Go HTTP client': [25, 25],
                'Other': [103, 20],
            },
        })
        validate(self.data)
        self.assertEqual(sum(self.data['blocks']), self.data['notFound'])
        self.assertEqual(sum(row[0] for row in self.data['labels'].values()), self.data['notFound'])

    def test_shape_identity_and_totals(self):
        without_paths = dict(self.data)
        del without_paths['paths']
        for bad in (None, [], {}, without_paths, dict(self.data, host='other.invalid'),
                    dict(self.data, day='2027-01-03'), dict(self.data, ip='192.0.2.1'),
                    dict(self.data, requests=True), dict(self.data, requests=598),
                    dict(self.data, notFound='599'), dict(self.data, paths=600),
                    dict(self.data, blocks=[282, 51, 11, 11, 18]),
                    dict(self.data, blocks=[282, 51, 11, 11, 18, 225]),
                    dict(self.data, labels=None)):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                validate(bad)
        for row in ([104, 20], [103, 104], [103, '20'], [103], [103, 20, '/private'], None):
            with self.subTest(row=row), self.assertRaises(ValueError):
                validate(dict(self.data, labels=dict(self.data['labels'], Other=row)))
        renamed = deepcopy(self.data)
        renamed['labels']['raw user agent'] = renamed['labels'].pop('Other')
        with self.assertRaises(ValueError):
            validate(renamed)
        # A withheld path count must remain withheld even if a replacement would clear the floor.
        exposed = deepcopy(self.data)
        exposed['labels']['Claude-User'][1] = 20
        with self.assertRaises(ValueError):
            validate(exposed)
        # A single label cannot include more distinct paths than the whole study.
        with self.assertRaises(ValueError):
            validate(dict(self.data, paths=183))

    def test_suppression_even_when_the_totals_reconcile(self):
        for small in range(10):
            labels = deepcopy(self.data['labels'])
            labels['Other'] = [small, None]
            labels['LeakIX'][0] += self.data['labels']['Other'][0] - small
            for change in (dict(requests=self.data['notFound'] + small), dict(labels=labels),
                           dict(labels=dict(self.data['labels'], Other=[103, small])),
                           dict(blocks=[282, 51, small, 22 - small, 18, 226])):
                with self.subTest(change=change), self.assertRaises(ValueError):
                    validate(dict(self.data, **change))

    def test_utc_release_includes_both_readers_and_only_reviewed_data(self):
        self.assertEqual(SLUG, '2027-01-02-api-launch')
        with TemporaryDirectory() as tmp:
            stage = Path(tmp)
            (stage / 'data').mkdir()
            article = stage / 'cases' / SLUG / 'index.html'
            download = stage / 'data' / FILE
            links, slugs = [], []
            for day in (2, 3):
                page = render(stage, PAGE, ORIGIN, links, slugs, date(2027, 1, day))
                self.assertFalse(article.exists() or download.exists())
                self.assertFalse(list(stage.glob('api-launch-*.css')))
                self.assertEqual((links, slugs), ([], []))
                for hidden in ('599', 'WhiteWebSecurity', SLUG, FILE):
                    self.assertNotIn(hidden, page)
            page = render(stage, PAGE, ORIGIN, links, slugs, date(2027, 1, 4))
            css, = stage.glob('api-launch-*.css')
            self.assertIn('./' + css.name, page)
            self.assertEqual(slugs, [SLUG])
            self.assertEqual(len(links), 1)
            self.assertIn('cases/' + SLUG + '/', links[0])
            self.assertIn('id="api-launch"', page)
            self.assertIn('data-day="2027-01-02"', page)
            self.assertNotIn('<!-- API launch', page)
            permanent = article.read_text(encoding='utf-8')
            self.assertIn('../../data/' + FILE, permanent)
            self.assertIn('../../' + css.name, permanent)
            self.assertIn(ORIGIN + 'cases/' + SLUG + '/', permanent)
            self.assertEqual(json.loads(download.read_text(encoding='utf-8')), self.data)
            for copy in (page, permanent):
                for field in ('api.coolcode.ca', '599', '404', FILE):
                    self.assertIn(field, copy)
                self.assertNotRegex(copy, r'\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b')
